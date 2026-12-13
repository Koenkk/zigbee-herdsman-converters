import * as exposes from "../lib/exposes";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Fz, Tz, Zh} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

const GANGS = 5;
const COLOUR_DP = 107;

const colours = {
    red: [2, 1000],
    orange: [30, 1000],
    yellow: [57, 853],
    green: [130, 1000],
    blue: [241, 1000],
    indigo: [265, 980],
    violet: [281, 980],
    white: [0, 0],
    magenta: [300, 1000],
    cyan: [180, 1000],
} as const;
type Colour = keyof typeof colours;
type LedState = "on" | "off";
type LedField = "color" | "brightness";

const colourNames = Object.keys(colours);
const colourCache = new Map<string, Buffer>();

function isColour(value: unknown): value is Colour {
    return typeof value === "string" && Object.hasOwn(colours, value);
}

function toInt(value: unknown, min: number, max: number, label: string): number {
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max) {
        throw new Error(`${label} must be between ${min} and ${max}`);
    }
    return Math.round(number);
}

function writeRaw(buffer: Buffer, offset: number, hue: number, saturation: number, brightness: unknown): void {
    buffer[offset] = toInt(brightness, 0, 100, "Brightness");
    buffer.writeUInt16BE(toInt(hue, 0, 360, "Hue"), offset + 1);
    buffer.writeUInt16BE(toInt(saturation, 0, 1000, "Saturation"), offset + 3);
}

function writeNamed(buffer: Buffer, offset: number, colour: unknown, brightness: number): void {
    if (!isColour(colour)) {
        throw new Error(`Unsupported colour: ${colour}`);
    }
    const [hue, saturation] = colours[colour];
    writeRaw(buffer, offset, hue, saturation, brightness);
}

function decodeBlock(buffer: Buffer, offset: number): {colour: Colour; brightness: number; hue: number; saturation: number} {
    const brightness = buffer[offset];
    const hue = buffer.readUInt16BE(offset + 1);
    const saturation = buffer.readUInt16BE(offset + 3);

    let best: Colour = "white";
    let bestScore = Number.POSITIVE_INFINITY;
    for (const name of Object.keys(colours)) {
        if (!isColour(name)) {
            continue;
        }
        const [candidateHue, candidateSaturation] = colours[name];
        const distance = Math.abs(candidateHue - hue) % 360;
        const score = Math.min(distance, 360 - distance) + Math.abs(candidateSaturation - saturation) / 5;
        if (score < bestScore) {
            bestScore = score;
            best = name;
        }
    }
    return {colour: best, brightness, hue, saturation};
}

function buildInitialPayload(): Buffer {
    const buffer = Buffer.alloc(1 + GANGS * 10);
    buffer[0] = 0x01;
    for (let gang = 0; gang < GANGS; gang++) {
        const offset = 1 + gang * 10;
        writeNamed(buffer, offset, "white", 100);
        writeNamed(buffer, offset + 5, "white", 0);
    }
    return buffer;
}

function blockOffset(gang: number, state: LedState): number {
    return 1 + (gang - 1) * 10 + (state === "off" ? 5 : 0);
}

function parseProperty(key: string): {offset: number; field: LedField} {
    const match = /^l([1-5])_(on|off)_(color|brightness)$/.exec(key);
    if (!match) {
        throw new Error(`Unknown LED property: ${key}`);
    }

    const state = match[2];
    const field = match[3];
    if ((state !== "on" && state !== "off") || (field !== "color" && field !== "brightness")) {
        throw new Error(`Unknown LED property: ${key}`);
    }

    return {offset: blockOffset(Number(match[1]), state), field};
}

async function updatePayload(entity: Zh.Endpoint | Zh.Group, meta: Tz.Meta, mutate: (buffer: Buffer) => void): Promise<void> {
    const id = meta.device?.ieeeAddr;
    if (!id) {
        throw new Error("Cannot identify the Zigbee device");
    }

    const buffer = Buffer.from(colourCache.get(id) ?? buildInitialPayload());
    mutate(buffer);

    await tuya.sendDataPointRaw(entity, COLOUR_DP, buffer);
    colourCache.set(id, Buffer.from(buffer));
}

const fromZigbeeColour = {
    cluster: "manuSpecificTuya",
    type: ["commandDataReport", "commandDataResponse"],
    convert: (model, msg) => {
        const dp = msg.data.dpValues?.find((item) => item.dp === COLOUR_DP);
        if (!dp) {
            return;
        }

        const buffer = Buffer.from(dp.data);
        if (buffer.length < 1 + GANGS * 10) {
            return;
        }

        const id = msg.device?.ieeeAddr;
        if (id) {
            colourCache.set(id, Buffer.from(buffer));
        }

        const result: Record<string, string | number> = {};
        for (let gang = 1; gang <= GANGS; gang++) {
            for (const state of ["on", "off"] as const) {
                const decoded = decodeBlock(buffer, blockOffset(gang, state));
                result[`l${gang}_${state}_color`] = decoded.colour;
                result[`l${gang}_${state}_brightness`] = decoded.brightness;
            }
        }
        return result;
    },
} satisfies Fz.Converter<"manuSpecificTuya", undefined, ["commandDataReport", "commandDataResponse"]>;

const ledKeys = Array.from({length: GANGS}, (_, index) => index + 1).flatMap((gang) =>
    (["on", "off"] as const).flatMap((state) => [`l${gang}_${state}_color`, `l${gang}_${state}_brightness`]),
);

const toZigbeeColour = {
    key: ledKeys,
    convertSet: async (entity, key, value, meta) => {
        const {offset, field} = parseProperty(key);
        await updatePayload(entity, meta, (buffer) => {
            const current = decodeBlock(buffer, offset);
            if (field === "color") {
                writeNamed(buffer, offset, value, current.brightness);
            } else {
                writeRaw(buffer, offset, current.hue, current.saturation, value);
            }
        });
        return {state: {[key]: value}};
    },
} satisfies Tz.Converter;

const ledExposes = [];
for (let gang = 1; gang <= GANGS; gang++) {
    for (const state of ["on", "off"] as const) {
        const prefix = `l${gang}_${state}`;
        ledExposes.push(
            exposes.enum(`${prefix}_color`, ea.ALL, colourNames).withDescription(`Gang ${gang} ${state.toUpperCase()} LED colour`),
            exposes
                .numeric(`${prefix}_brightness`, ea.ALL)
                .withValueMin(0)
                .withValueMax(100)
                .withValueStep(1)
                .withDescription(`Gang ${gang} ${state.toUpperCase()} LED brightness`),
        );
    }
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0505B", ["_TZ3210_mcm6m1ma", "_TZ3210_klsm24op", "_TZ3210_pdqu9pot"]),
        model: "DL41-03-10-R-ZB",
        vendor: "Oz Smart Things",
        description: "Oz Smart RGBW Zigbee downlight 10w",
        extend: [tuya.modernExtend.tuyaLight({colorTemp: {range: [153, 500]}, color: true})],
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_kgidynmc"]),
        model: "TS0601_5_gang",
        vendor: "Oz Smart Things",
        description: "5 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [fromZigbeeColour],
        toZigbee: [toZigbeeColour],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            tuya.exposes.switch().withEndpoint("l4"),
            tuya.exposes.switch().withEndpoint("l5"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...ledExposes,
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1, l5: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
];
