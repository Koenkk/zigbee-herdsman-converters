import * as exposes from "./exposes";
import * as tuya from "./tuya";
import type {Fz, Tz, Zh} from "./types";

const ea = exposes.access;

export type TuyaLedColorPalette = Readonly<Record<string, readonly [hue: number, saturation: number]>>;

export const tuyaLedColors = {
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
} as const satisfies TuyaLedColorPalette;

export interface TuyaLedColorSupportOptions {
    datapoint: number;
    gangCount: number;
    endpointPrefix?: string;
    colors?: TuyaLedColorPalette;
}

type LedState = "on" | "off";
type LedField = "color" | "brightness";

const colourCache = new Map<string, Buffer>();

function isColor(value: unknown, colors: TuyaLedColorPalette): value is string {
    return typeof value === "string" && Object.hasOwn(colors, value);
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

function writeNamed(buffer: Buffer, offset: number, color: unknown, brightness: number, colors: TuyaLedColorPalette): void {
    if (!isColor(color, colors)) {
        throw new Error(`Unsupported colour: ${color}`);
    }
    const [hue, saturation] = colors[color];
    writeRaw(buffer, offset, hue, saturation, brightness);
}

function decodeBlock(
    buffer: Buffer,
    offset: number,
    colors: TuyaLedColorPalette,
    colorNames: string[],
): {color: string; brightness: number; hue: number; saturation: number} {
    const brightness = buffer[offset];
    const hue = buffer.readUInt16BE(offset + 1);
    const saturation = buffer.readUInt16BE(offset + 3);

    let best = colorNames[0];
    let bestScore = Number.POSITIVE_INFINITY;
    for (const name of colorNames) {
        const color = colors[name];
        if (!color) {
            continue;
        }
        const [candidateHue, candidateSaturation] = color;
        const distance = Math.abs(candidateHue - hue) % 360;
        const score = Math.min(distance, 360 - distance) + Math.abs(candidateSaturation - saturation) / 5;
        if (score < bestScore) {
            bestScore = score;
            best = name;
        }
    }
    return {color: best, brightness, hue, saturation};
}

export function createTuyaLedColorSupport({datapoint, gangCount, endpointPrefix = "l", colors = tuyaLedColors}: TuyaLedColorSupportOptions) {
    if (!Number.isInteger(datapoint) || datapoint < 0 || datapoint > 255) {
        throw new Error(`Invalid Tuya datapoint: ${datapoint}`);
    }
    if (!Number.isSafeInteger(gangCount) || gangCount < 1) {
        throw new Error(`Invalid gang count: ${gangCount}`);
    }
    if (endpointPrefix.length === 0) {
        throw new Error("Endpoint prefix must not be empty");
    }

    const colorNames = Object.keys(colors);
    if (colorNames.length === 0) {
        throw new Error("At least one LED color must be configured");
    }
    const keyFor = (gang: number) => `${endpointPrefix}${gang}`;
    const blockOffset = (gang: number, state: LedState) => 1 + (gang - 1) * 10 + (state === "off" ? 5 : 0);
    const cacheKey = (ieeeAddress: string) => `${ieeeAddress}:${datapoint}`;

    function buildPayloadFromState(state: Tz.Meta["state"]): Buffer | undefined {
        const buffer = Buffer.alloc(1 + gangCount * 10);
        buffer[0] = 0x01;
        for (let gang = 1; gang <= gangCount; gang++) {
            for (const ledState of ["on", "off"] as const) {
                const prefix = `${keyFor(gang)}_${ledState}`;
                const color = state[`${prefix}_color`];
                const brightness = state[`${prefix}_brightness`];
                if (!isColor(color, colors) || brightness === undefined) {
                    return;
                }

                writeNamed(buffer, blockOffset(gang, ledState), color, toInt(brightness, 0, 100, "Brightness"), colors);
            }
        }
        return buffer;
    }

    async function updatePayload(entity: Zh.Endpoint | Zh.Group, meta: Tz.Meta, mutate: (buffer: Buffer) => void): Promise<void> {
        const ieeeAddress = meta.device?.ieeeAddr;
        if (!ieeeAddress) {
            throw new Error("Cannot identify the Zigbee device");
        }

        const key = cacheKey(ieeeAddress);
        let payload = colourCache.get(key);
        if (!payload) {
            payload = buildPayloadFromState(meta.state);
            if (!payload) {
                await entity.command("manuSpecificTuya", "dataQuery", {});
                throw new Error("Requested current LED settings; wait for the DP107 report and retry");
            }
        }

        const buffer = Buffer.from(payload);
        mutate(buffer);

        await tuya.sendDataPointRaw(entity, datapoint, buffer);
        colourCache.set(key, Buffer.from(buffer));
    }

    const fromZigbee = {
        cluster: "manuSpecificTuya",
        type: ["commandDataReport", "commandDataResponse"],
        convert: (model, msg) => {
            const dp = msg.data.dpValues?.find((item) => item.dp === datapoint);
            if (!dp) {
                return;
            }

            const buffer = Buffer.from(dp.data);
            if (buffer.length < 1 + gangCount * 10) {
                return;
            }

            const ieeeAddress = msg.device?.ieeeAddr;
            if (ieeeAddress) {
                colourCache.set(cacheKey(ieeeAddress), Buffer.from(buffer));
            }

            const result: Record<string, string | number> = {};
            for (let gang = 1; gang <= gangCount; gang++) {
                for (const state of ["on", "off"] as const) {
                    const decoded = decodeBlock(buffer, blockOffset(gang, state), colors, colorNames);
                    result[`${keyFor(gang)}_${state}_color`] = decoded.color;
                    result[`${keyFor(gang)}_${state}_brightness`] = decoded.brightness;
                }
            }
            return result;
        },
    } satisfies Fz.Converter<"manuSpecificTuya", undefined, ["commandDataReport", "commandDataResponse"]>;

    const propertyOffsets = new Map<string, {offset: number; field: LedField}>();
    for (let gang = 1; gang <= gangCount; gang++) {
        for (const state of ["on", "off"] as const) {
            const offset = blockOffset(gang, state);
            const prefix = `${keyFor(gang)}_${state}`;
            propertyOffsets.set(`${prefix}_color`, {offset, field: "color"});
            propertyOffsets.set(`${prefix}_brightness`, {offset, field: "brightness"});
        }
    }

    const toZigbee = {
        key: [...propertyOffsets.keys()],
        convertSet: async (entity, key, value, meta) => {
            const property = propertyOffsets.get(key);
            if (!property) {
                throw new Error(`Unknown LED property: ${key}`);
            }

            await updatePayload(entity, meta, (buffer) => {
                const current = decodeBlock(buffer, property.offset, colors, colorNames);
                if (property.field === "color") {
                    writeNamed(buffer, property.offset, value, current.brightness, colors);
                } else {
                    writeRaw(buffer, property.offset, current.hue, current.saturation, value);
                }
            });
            return {state: {[key]: value}};
        },
    } satisfies Tz.Converter;

    const ledExposes = [];
    for (let gang = 1; gang <= gangCount; gang++) {
        for (const state of ["on", "off"] as const) {
            const prefix = `${keyFor(gang)}_${state}`;
            ledExposes.push(
                exposes.enum(`${prefix}_color`, ea.ALL, colorNames).withDescription(`Gang ${gang} ${state.toUpperCase()} LED colour`),
                exposes
                    .numeric(`${prefix}_brightness`, ea.ALL)
                    .withValueMin(0)
                    .withValueMax(100)
                    .withValueStep(1)
                    .withDescription(`Gang ${gang} ${state.toUpperCase()} LED brightness`),
            );
        }
    }

    return {fromZigbee, toZigbee, exposes: ledExposes};
}
