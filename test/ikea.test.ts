import {describe, expect, it, vi} from "vitest";
import {ikeaLight} from "../src/lib/ikea";
import type {KeyValue, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

const IKEA_MANUFACTURER_ID = 4476;

const publish = async (message: KeyValue, options: KeyValue = {}) => {
    const converters = ikeaLight({colorTemp: true}).toZigbee;
    const device = mockDevice({
        modelID: "test",
        manufacturerID: IKEA_MANUFACTURER_ID,
        endpoints: [{ID: 1, inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}],
    });
    const endpoint = device.getEndpoint(1);
    const used: Tz.Converter[] = [];
    const states: KeyValue[] = [];

    for (const [key, value] of Object.entries(message)) {
        const converter = converters.find((c) => c.key.includes(key));
        if (!converter || used.includes(converter)) {
            continue;
        }
        // @ts-expect-error minimal mock
        const meta: Tz.Meta = {message: {...message}, options, state: {state: "OFF"}, mapped: {meta: {}}, endpoint_name: undefined};
        const result = await converter.convertSet(endpoint, key, value, meta);
        used.push(converter);
        if (result?.state) {
            states.push(result.state);
        }
    }

    const commands = vi.mocked(endpoint.command).mock.calls.map((c) => ({cluster: c[0], command: c[1], payload: c[2] as KeyValue}));
    return {commands, state: Object.assign({}, ...states)};
};

describe("IKEA light: brightness & color with a transition", () => {
    const BRIGHTNESS = {brightness: 190};
    const COLOR_TEMP = {color_temp: 323};

    describe("by default", () => {
        it("transitions the color and not the brightness", async () => {
            const {commands} = await publish({state: "ON", transition: 5, ...BRIGHTNESS, ...COLOR_TEMP});

            expect(commands.find((c) => c.command === "moveToLevelWithOnOff").payload.transtime).toBe(0);
            expect(commands.find((c) => c.command === "moveToColorTemp").payload.transtime).toBe(50);
        });
    });

    describe("with ikea_prefer_brightness_transition", () => {
        const options = {ikea_prefer_brightness_transition: true};

        it.each([
            ["brightness before color", {state: "ON", transition: 5, ...BRIGHTNESS, ...COLOR_TEMP}],
            ["color before brightness", {state: "ON", transition: 5, ...COLOR_TEMP, ...BRIGHTNESS}],
        ])("sends the instant color first, then the brightness transition (%s)", async (_name, message) => {
            const {commands, state} = await publish(message, options);

            const sent = commands.filter((c) => c.command === "moveToLevelWithOnOff" || c.command === "moveToColorTemp");
            expect(sent.map((c) => c.command)).toStrictEqual(["moveToColorTemp", "moveToLevelWithOnOff"]);
            expect(sent[0].payload.transtime).toBe(0);
            expect(sent[1].payload.transtime).toBe(50);

            expect(state).toMatchObject({brightness: 190, color_temp: 323});
        });

        it("applies the transition option to the brightness only", async () => {
            const {commands} = await publish({state: "ON", ...BRIGHTNESS, ...COLOR_TEMP}, {...options, transition: 5});

            expect(commands.map((c) => [c.command, c.payload.transtime])).toStrictEqual([
                ["moveToColorTemp", 0],
                ["moveToLevelWithOnOff", 50],
            ]);
        });

        it("still transitions when only brightness is set", async () => {
            const {commands} = await publish({state: "ON", transition: 5, ...BRIGHTNESS}, options);
            expect(commands.map((c) => [c.command, c.payload.transtime])).toStrictEqual([["moveToLevelWithOnOff", 50]]);
        });

        it("still transitions when only color_temp is set", async () => {
            const {commands} = await publish({transition: 5, ...COLOR_TEMP}, options);
            expect(commands.map((c) => [c.command, c.payload.transtime])).toStrictEqual([["moveToColorTemp", 50]]);
        });
    });
});
