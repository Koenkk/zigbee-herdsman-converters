import * as exposes from "../exposes";
import * as globalStore from "../store";
import * as tuya from "../tuya";
import type {Fz, KeyValueAny, Tz} from "../types";
import * as utils from "../utils";

const ea = exposes.access;

export type TuyaLedColorPalette = Readonly<Record<string, readonly [hue: number, saturation: number]>>;

export const tuyaLedColors: TuyaLedColorPalette = {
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

export function createTuyaLedColorSupport({
    datapoint,
    gangCount,
    endpointPrefix = "l",
    colors = tuyaLedColors,
}: {
    datapoint: number;
    gangCount: number;
    endpointPrefix?: string;
    colors?: TuyaLedColorPalette;
}) {
    const storeKey = `tuyaLedColor_${datapoint}`;
    const colorNames = Object.keys(colors);

    // Payload: 1 header byte, followed by an ON and OFF block per gang.
    // Block: brightness (1 byte), hue (2 bytes), saturation (2 bytes).
    const blocks = Array.from({length: gangCount * 2}, (_, i) => {
        const gang = Math.floor(i / 2) + 1;
        const state = i % 2 === 0 ? "on" : "off";
        return {prefix: `${endpointPrefix}${gang}_${state}`, offset: 1 + i * 5, description: `Gang ${gang} ${state.toUpperCase()} LED`};
    });
    const payloadLength = 1 + blocks.length * 5;

    const writeColor = (payload: Buffer, offset: number, color: string) => {
        utils.validateValue(color, colorNames);
        const [hue, saturation] = colors[color];
        payload.writeUInt16BE(hue, offset + 1);
        payload.writeUInt16BE(saturation, offset + 3);
    };

    const writeBrightness = (payload: Buffer, offset: number, value: unknown) => {
        const brightness = utils.toNumber(value, "brightness");
        if (brightness < 0 || brightness > 100) throw new Error("Brightness must be between 0 and 100");
        payload[offset] = Math.round(brightness);
    };

    const readColor = (payload: Buffer, offset: number) => {
        const hue = payload.readUInt16BE(offset + 1);
        const saturation = payload.readUInt16BE(offset + 3);
        const distance = (name: string) => {
            const hueDistance = Math.abs(colors[name][0] - hue) % 360;
            return Math.min(hueDistance, 360 - hueDistance) + Math.abs(colors[name][1] - saturation) / 5;
        };
        return colorNames.reduce((best, name) => (distance(name) < distance(best) ? name : best));
    };

    const payloadFromState = (state: KeyValueAny) => {
        const payload = Buffer.alloc(payloadLength);
        payload[0] = 1;
        for (const {prefix, offset} of blocks) {
            const color = state[`${prefix}_color`];
            const brightness = state[`${prefix}_brightness`];
            if (!colorNames.includes(color) || !utils.isNumber(brightness)) return;
            writeColor(payload, offset, color);
            writeBrightness(payload, offset, brightness);
        }
        return payload;
    };

    const fromZigbee = {
        cluster: "manuSpecificTuya",
        type: ["commandDataReport", "commandDataResponse"],
        convert: (model, msg) => {
            const data = msg.data.dpValues?.find((d) => d.dp === datapoint)?.data;
            if (!data || data.length < payloadLength) return;

            const payload = Buffer.from(data);
            globalStore.putValue(msg.device, storeKey, payload);
            return Object.fromEntries(
                blocks.flatMap(({prefix, offset}) => [
                    [`${prefix}_color`, readColor(payload, offset)],
                    [`${prefix}_brightness`, payload[offset]],
                ]),
            );
        },
    } satisfies Fz.Converter<"manuSpecificTuya", undefined, ["commandDataReport", "commandDataResponse"]>;

    const toZigbee = {
        key: blocks.flatMap(({prefix}) => [`${prefix}_color`, `${prefix}_brightness`]),
        convertSet: async (entity, key, value, meta) => {
            utils.assertEndpoint(entity);
            // All LEDs are written at once, so the settings of the others must be known to not overwrite them.
            const current = globalStore.getValue(meta.device, storeKey) ?? payloadFromState(meta.state);
            if (!current) {
                await entity.command("manuSpecificTuya", "dataQuery", {});
                throw new Error(`Requested current LED settings; wait for the DP${datapoint} report and retry`);
            }

            const payload = Buffer.from(current);
            const {offset} = blocks.find(({prefix}) => key.startsWith(`${prefix}_`));
            if (key.endsWith("_color")) {
                writeColor(payload, offset, value as string);
            } else {
                writeBrightness(payload, offset, value);
            }

            await tuya.sendDataPointRaw(entity, datapoint, payload);
            globalStore.putValue(meta.device, storeKey, payload);
            return {state: {[key]: value}};
        },
    } satisfies Tz.Converter;

    return {
        fromZigbee,
        toZigbee,
        exposes: blocks.flatMap(({prefix, description}) => [
            exposes.enum(`${prefix}_color`, ea.ALL, colorNames).withDescription(`${description} colour`),
            exposes
                .numeric(`${prefix}_brightness`, ea.ALL)
                .withValueMin(0)
                .withValueMax(100)
                .withValueStep(1)
                .withDescription(`${description} brightness`),
        ]),
    };
}
