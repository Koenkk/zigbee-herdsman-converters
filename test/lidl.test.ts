import {beforeEach, describe, expect, it} from "vitest";
import {findByDevice, type Tz} from "../src/index";
import * as store from "../src/lib/store";
import * as tuya from "../src/lib/tuya";
import type {KeyValue} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Lidl 14149505L/14149506L_2", () => {
    beforeEach(() => store.clear());

    async function setup(message: KeyValue) {
        const device = mockDevice({modelID: "TS0505B", manufacturerName: "_TZ3210_iystcadi", endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const endpoint = device.getEndpoint(1);
        const meta: Tz.Meta = {
            device,
            mapped: definition,
            message,
            state: {brightness: 120, color_mode: "hs", color: {hue: 120, saturation: 100}},
            options: {color_sync: false},
            endpoint_name: undefined,
            publish: () => {},
            deviceExposesChanged: () => {},
        };
        store.putValue(endpoint, "brightness", 120);
        return {definition, endpoint, meta};
    }

    it.each([153, 250, 370, 500])("sends %i mireds without Tuya 0-254 scaling", async (colorTemp) => {
        const {definition, endpoint, meta} = await setup({color_temp: colorTemp});
        const converter = definition.toZigbee.find((converter) => converter.key.includes("color_temp"));
        const result = await converter.convertSet(endpoint, "color_temp", colorTemp, meta);

        expect(endpoint.command).toHaveBeenNthCalledWith(1, "lightingColorCtrl", "tuyaRgbMode", {enable: 0});
        expect(endpoint.command).toHaveBeenNthCalledWith(
            2,
            "lightingColorCtrl",
            "moveToColorTemp",
            {colortemp: colorTemp, transtime: 0, optionsMask: 0, optionsOverride: 0},
            {},
        );
        expect(endpoint.command).toHaveBeenNthCalledWith(
            3,
            "genLevelCtrl",
            "moveToLevel",
            {level: 120, transtime: 0, optionsMask: 0, optionsOverride: 0},
            {},
        );
        expect(result).toEqual({state: {color_mode: "color_temp", color_temp: colorTemp}});
    });

    it("uses mireds when brightness and color temperature are sent together", async () => {
        const {definition, endpoint, meta} = await setup({brightness: 180, color_temp: 370});
        const converter = definition.toZigbee.find((converter) => converter.key.includes("brightness"));
        const result = await converter.convertSet(endpoint, "brightness", 180, meta);

        expect(endpoint.command).toHaveBeenCalledWith(
            "lightingColorCtrl",
            "moveToColorTemp",
            {colortemp: 370, transtime: 0, optionsMask: 0, optionsOverride: 0},
            {},
        );
        expect(result).toEqual({state: {color_mode: "color_temp", color_temp: 370}});
        expect(store.getValue(endpoint, "brightness")).toBe(180);
    });

    it.each(["color_temp", "brightness"])("preserves TS0505A scaling for %s commands", async (key) => {
        const device = mockDevice({modelID: "TS0505A", manufacturerName: "_TZ3000_sosdczdl", endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const {meta} = await setup({brightness: 180, color_temp: 500});
        meta.device = device;
        meta.mapped = definition;
        const endpoint = device.getEndpoint(1);

        await tuya.tz.led_control.convertSet(endpoint, key, key === "color_temp" ? 500 : 180, meta);

        expect(endpoint.command).toHaveBeenCalledWith(
            "lightingColorCtrl",
            "moveToColorTemp",
            {colortemp: 0, transtime: 0, optionsMask: 0, optionsOverride: 0},
            {},
        );
    });
});

describe("Lidl HG06467", () => {
    beforeEach(() => store.clear());

    async function setup(message: KeyValue, state: KeyValue = {}) {
        const device = mockDevice({modelID: "TS0601", manufacturerName: "_TZE200_s8gkrkxk", endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const endpoint = device.getEndpoint(1);
        const meta: Tz.Meta = {
            device,
            mapped: definition,
            message,
            state,
            options: {},
            endpoint_name: undefined,
            publish: () => {},
            deviceExposesChanged: () => {},
        };
        const toLight = definition.toZigbee.find((c) => c.key.includes("light_mode"));
        const fromLight = definition.fromZigbee.find((c) => c.cluster === "manuSpecificTuya");
        return {definition, endpoint, meta, toLight, fromLight};
    }

    function dpCalls(endpoint: ReturnType<typeof mockDevice>["endpoints"][0]) {
        return endpoint.command.mock.calls
            .filter(([cluster, cmd]) => cluster === "manuSpecificTuya" && cmd === "dataRequest")
            .map(([, , payload]) => {
                const {dp, datatype, data} = payload.dpValues[0];
                const buf = Buffer.from(data);
                if (datatype === tuya.dataTypes.enum) return {dp, datatype, value: buf[0]};
                if (datatype === tuya.dataTypes.number) return {dp, datatype, value: buf.readUInt32BE(0)};
                if (datatype === tuya.dataTypes.string) return {dp, datatype, value: buf.toString("ascii")};
                return {dp, datatype, value: buf};
            });
    }

    it("enters white_effect by sending DP 2=0, DP 3=brightness, and DP 6=EESS without RGB colors", async () => {
        const state = {
            light_mode: "white",
            white_brightness: 254,
            effect_name: "glow",
            effect_speed: 50,
            effect_colors_on: [1],
            effect_color_1: "#ff0000",
        };
        const {endpoint, meta, toLight} = await setup({light_mode: "white_effect"}, state);

        const result = await toLight.convertSet(endpoint, "light_mode", "white_effect", meta);

        expect(dpCalls(endpoint)).toEqual([
            {dp: 2, datatype: tuya.dataTypes.enum, value: 0},
            {dp: 3, datatype: tuya.dataTypes.number, value: 1000},
            {dp: 6, datatype: tuya.dataTypes.string, value: "0f32"},
        ]);
        expect(result.state).toMatchObject({
            light_mode: "white_effect",
            color_mode: "white",
            brightness: 254,
            white_brightness: 254,
            effect_name: "glow",
            effect_speed: 50,
            effect_color_1: "#ff0000",
        });
    });

    it("stays in white_effect and sends only DP 6 when changing effect_name or effect_speed", async () => {
        const state = {
            light_mode: "white_effect",
            white_brightness: 200,
            effect_name: "glow",
            effect_speed: 50,
            effect_colors_on: [1],
            effect_color_1: "#ff0000",
        };
        const {endpoint, meta, toLight} = await setup({effect_name: "fading", effect_speed: 100}, state);

        const result = await toLight.convertSet(endpoint, "effect_name", "fading", meta);

        expect(dpCalls(endpoint)).toEqual([{dp: 6, datatype: tuya.dataTypes.string, value: "0a64"}]);
        expect(result.state).toMatchObject({
            light_mode: "white_effect",
            color_mode: "white",
            brightness: 200,
            effect_name: "fading",
            effect_speed: 100,
        });
    });

    it("updates brightness in white_effect via DP 2=0, DP 3, and DP 6", async () => {
        const state = {
            light_mode: "white_effect",
            white_brightness: 254,
            effect_name: "twinkle",
            effect_speed: 50,
            effect_colors_on: [1],
            effect_color_1: "#ff0000",
        };
        const {endpoint, meta, toLight} = await setup({brightness: 127}, state);

        const result = await toLight.convertSet(endpoint, "brightness", 127, meta);

        expect(dpCalls(endpoint)).toEqual([
            {dp: 2, datatype: tuya.dataTypes.enum, value: 0},
            {dp: 3, datatype: tuya.dataTypes.number, value: 500},
            {dp: 6, datatype: tuya.dataTypes.string, value: "0432"},
        ]);
        expect(result.state).toMatchObject({
            light_mode: "white_effect",
            color_mode: "white",
            brightness: 127,
            white_brightness: 127,
        });
    });

    it("switches from white_effect to RGB effect when editing gradient or palette color", async () => {
        const state = {
            light_mode: "white_effect",
            white_brightness: 254,
            effect_name: "glow",
            effect_speed: 50,
            effect_colors_on: [1],
            effect_color_1: "#ff0000",
        };
        const {endpoint, meta, toLight} = await setup({gradient: ["#00ff00", "#0000ff"]}, state);

        const result = await toLight.convertSet(endpoint, "gradient", ["#00ff00", "#0000ff"], meta);

        expect(dpCalls(endpoint)).toEqual([
            {dp: 2, datatype: tuya.dataTypes.enum, value: 2},
            {dp: 6, datatype: tuya.dataTypes.string, value: "0f3200ff000000ff"},
        ]);
        expect(result.state).toMatchObject({
            light_mode: "effect",
            color_mode: "hs",
            effect_name: "glow",
        });
    });

    it("preserves white_effect and stored RGB palette on DP 2=0 and 4-char DP 6 echoes", async () => {
        const state = {
            light_mode: "white_effect",
            white_brightness: 254,
            effect_name: "glow",
            effect_speed: 50,
            effect_colors_on: [1],
            effect_color_1: "#ffca8a",
        };
        const {definition, endpoint, fromLight} = await setup({}, state);
        store.putValue(endpoint, "hg06467Sent", {2: "0", 6: "0f32"});

        const modeEcho = fromLight.convert(
            definition,
            {
                type: "commandDataResponse",
                endpoint,
                data: {dpValues: [{dp: 2, datatype: tuya.dataTypes.enum, data: [0]}]},
            } as never,
            () => {},
            {},
            {state, device: endpoint.getDevice(), logger: console as never},
        );
        expect(modeEcho).toMatchObject({light_mode: "white_effect", color_mode: "white", brightness: 254});

        const effectEcho = fromLight.convert(
            definition,
            {
                type: "commandDataResponse",
                endpoint,
                data: {dpValues: [{dp: 6, datatype: tuya.dataTypes.string, data: Array.from(Buffer.from("0f32", "ascii"))}]},
            } as never,
            () => {},
            {},
            {state, device: endpoint.getDevice(), logger: console as never},
        );
        expect(effectEcho).toMatchObject({
            light_mode: "white_effect",
            color_mode: "white",
            effect_name: "glow",
            effect_speed: 50,
            brightness: 254,
        });
        // The stored RGB palette is kept.
        expect(effectEcho).toMatchObject({effect_color_1: "#ffca8a", effect_colors_on: [1]});
    });
});
