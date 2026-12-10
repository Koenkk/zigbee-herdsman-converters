import {presets as e} from "../lib/exposes";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const GANGS = 5;
const COLOUR_DP = 107;

// [hue 0-360, saturation 0-1000]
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
};
const colourNames = Object.keys(colours);

const colourCache = new Map();

function getDeviceId(entity, meta) {
    return meta?.device?.ieeeAddr ?? entity?.device?.ieeeAddr ?? entity?.getDevice?.()?.ieeeAddr ?? entity?.ieeeAddr;
}

function toInt(value, min, max, label) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) {
        throw new Error(`${label} must be between ${min} and ${max}`);
    }
    return Math.round(n);
}

function writeRaw(buffer, offset, hue, saturation, brightness) {
    buffer[offset] = toInt(brightness, 0, 100, "Brightness");
    buffer.writeUInt16BE(toInt(hue, 0, 360, "Hue"), offset + 1);
    buffer.writeUInt16BE(toInt(saturation, 0, 1000, "Saturation"), offset + 3);
}

function writeNamed(buffer, offset, colour, brightness) {
    if (!Object.hasOwn(colours, colour)) {
        throw new Error(`Unsupported colour: ${colour}`);
    }
    const [hue, saturation] = colours[colour];
    writeRaw(buffer, offset, hue, saturation, brightness);
}

function decodeBlock(buffer, offset) {
    const brightness = buffer[offset];
    const hue = buffer.readUInt16BE(offset + 1);
    const saturation = buffer.readUInt16BE(offset + 3);

    let best = "white";
    let bestScore = Number.POSITIVE_INFINITY;
    for (const [name, [h, s]] of Object.entries(colours)) {
        const d = Math.abs(h - hue) % 360;
        const score = Math.min(d, 360 - d) + Math.abs(s - saturation) / 5;
        if (score < bestScore) {
            bestScore = score;
            best = name;
        }
    }
    return {colour: best, brightness, hue, saturation};
}

// Used only if no DP107 report has been received yet.
function buildInitialPayload() {
    const buffer = Buffer.alloc(1 + GANGS * 10);
    buffer[0] = 0x01;
    for (let gang = 0; gang < GANGS; gang++) {
        const offset = 1 + gang * 10;
        writeNamed(buffer, offset, "white", 100); // ON
        writeNamed(buffer, offset + 5, "white", 0); // OFF
    }
    return buffer;
}

function blockOffset(gang, state) {
    return 1 + (gang - 1) * 10 + (state === "off" ? 5 : 0);
}

function parseProperty(key) {
    const m = /^l([1-5])_(on|off)_(color|brightness)$/.exec(key);
    if (!m) throw new Error(`Unknown LED property: ${key}`);
    return {offset: blockOffset(Number(m[1]), m[2]), field: m[3]};
}

async function updatePayload(entity, meta, mutate) {
    const id = getDeviceId(entity, meta);
    if (!id) throw new Error("Cannot identify the Zigbee device");

    const buffer = Buffer.from(colourCache.get(id) ?? buildInitialPayload());
    mutate(buffer);

    await tuya.sendDataPointRaw(entity, COLOUR_DP, Array.from(buffer));
    colourCache.set(id, Buffer.from(buffer));
}

const fromZigbeeColour = {
    cluster: "manuSpecificTuya",
    type: ["commandDataReport", "commandDataResponse"],
    convert: (model, msg) => {
        const dp = msg.data.dpValues?.find((item) => item.dp === COLOUR_DP);
        if (!dp) return;

        const buffer = Buffer.from(dp.data ?? []);
        if (buffer.length < 1 + GANGS * 10) return;

        const id = msg.device?.ieeeAddr;
        if (id) colourCache.set(id, Buffer.from(buffer));

        const result = {};
        for (let gang = 1; gang <= GANGS; gang++) {
            for (const state of ["on", "off"]) {
                const d = decodeBlock(buffer, blockOffset(gang, state));
                result[`l${gang}_${state}_color`] = d.colour;
                result[`l${gang}_${state}_brightness`] = d.brightness;
            }
        }
        return result;
    },
};

const ledKeys = Array.from({length: GANGS}, (_, i) => i + 1).flatMap((gang) =>
    ["on", "off"].flatMap((state) => [`l${gang}_${state}_color`, `l${gang}_${state}_brightness`]),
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
};

const ledExposes = [];
for (let gang = 1; gang <= GANGS; gang++) {
    for (const state of ["on", "off"]) {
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
        extend: [
            tuya.modernExtend.tuyaLight({
                colorTemp: {range: [153, 500]},
                color: true,
            }),
        ],
    },
    {
        fingerprint: [{modelID: "TS0601", manufacturerName: "_TZE284_kgidynmc"}],
        model: "TS0601_5_gang",
        vendor: "Oz Smart Things",
        description: "OzNexis Zigbee 5 Gang Light Switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [fromZigbeeColour],
        toZigbee: [toZigbeeColour],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
            exposes.binary("backlight_switch", ea.ALL, "ON", "OFF").withDescription("Enable or disable LED backlight"),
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
