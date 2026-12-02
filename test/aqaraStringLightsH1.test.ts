import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import {stringLights} from "../src/lib/lumi";
import type {Definition, KeyValueAny, Zh} from "../src/lib/types";
import {mockDevice} from "./utils";

const hex = (value: string) => Buffer.from(value, "hex");

function lights(modelID = "lumi.models.4447_6205") {
    return mockDevice({modelID, endpoints: [{ID: 1, inputClusterIDs: [0x0000, 0x0003, 0x0006, 0x0008, 0x0300, 0xfc0f]}]});
}

async function set(device: Zh.Device, key: string, value: unknown, state: KeyValueAny = {}) {
    const definition: Definition = await findByDevice(device);
    const converter = definition.toZigbee.find((c) => c.key.includes(key));
    const deviceExposesChanged = vi.fn();
    // @ts-expect-error mock meta
    const result = await converter.convertSet(device.getEndpoint(1), key, value, {
        device,
        message: {[key]: value},
        options: {},
        state,
        deviceExposesChanged,
    });
    return {result: result as {state: KeyValueAny}, deviceExposesChanged};
}

describe("Aqara Outdoor String Lights H1 (LB-L13D)", () => {
    describe("scene encoding", () => {
        // Expected bytes come from the external converter these lights were reverse engineered with.
        it.each([
            ["stretch", ["#ff0000", "#00ff00"], "0100a5000301020ef40f021082a1041aa3d6547ba1041a4ccd9999"],
            [
                "gradient",
                [
                    {hue: 240, saturation: 100},
                    {r: 255, g: 255, b: 255},
                ],
                "0100a5000301020ef50f021082a1041a26660f5ca1041a500f543b",
            ],
            ["repeat", ["#ffa500", {x: 0.3, y: 0.3}], "0100a4000301010f021082a20901041a801f70d7a20901041a4ccd4ccd"],
        ])("encodes a %s scene", (mode, colors, expected) => {
            expect(stringLights.encodeStaticScene(mode, colors)).toStrictEqual(hex(expected));
        });

        it("encodes an effect by name and by id", () => {
            const expected = hex("0100a50001071108183213021482a1041aa3d6547ba1041a26660f5c");
            expect(stringLights.encodeEffect("comet", 50, ["#ff0000", "#0000ff"])).toStrictEqual(expected);
            expect(stringLights.encodeEffect(17, 50, ["#ff0000", {hex: "#0000ff"}])).toStrictEqual(expected);
        });

        it("converts colors to xy with sRGB primaries", () => {
            expect(stringLights.colorToXy("#ff8000")).toStrictEqual([35585, 26675]);
        });

        it.each([
            ["an unknown mode", () => stringLights.encodeStaticScene("spiral", ["#ff0000"]), "mode must be"],
            ["no colors", () => stringLights.encodeStaticScene("stretch", []), "non-empty array"],
            ["black", () => stringLights.encodeStaticScene("stretch", ["#000000"]), "Black"],
            ["a malformed color", () => stringLights.encodeStaticScene("stretch", ["red"]), "Invalid color"],
            ["an unknown effect", () => stringLights.encodeEffect("disco", 50, ["#ff0000"]), "effect must be"],
            ["a speed out of range", () => stringLights.encodeEffect("comet", 0, ["#ff0000"]), "speed must be"],
            ["a scene too large for one frame", () => stringLights.encodeStaticScene("repeat", Array(8).fill("#ff0000")), "too large"],
        ])("refuses %s", (_, encode, message) => {
            expect(encode).toThrow(message);
        });
    });

    describe("definition", () => {
        it("exposes the names the existing external converter used", async () => {
            const definition = await findByDevice(lights());
            expect(definition.model).toBe("LB-L13D");
            const exposes = typeof definition.exposes === "function" ? definition.exposes(lights(), {}) : definition.exposes;
            expect(exposes.map((expose) => expose.property ?? expose.type)).toEqual(
                expect.arrayContaining([
                    "light",
                    "scene",
                    "scene_id",
                    "custom_scene",
                    "custom_effect",
                    "pattern",
                    "music_sync",
                    "music_sync_effect",
                    "music_sync_sensitivity",
                ]),
            );
        });

        it("gives the Permanent Outdoor Lights H1 the same controls", async () => {
            const permanent = await findByDevice(lights("lumi.models.4447_6206"));
            const strings = await findByDevice(lights());
            expect(permanent.model).toBe("LB-L15D");
            expect(permanent.whiteLabel?.map((w) => w.model)).toStrictEqual(["LB-L16D", "LB-L17D"]);
            const properties = async (definition: Definition, modelID?: string) =>
                (typeof definition.exposes === "function" ? definition.exposes(lights(modelID), {}) : definition.exposes).map(
                    (expose) => expose.property ?? expose.type,
                );
            expect(await properties(permanent, "lumi.models.4447_6206")).toStrictEqual(await properties(strings));
            expect(permanent.toZigbee.map((c) => c.key.join())).toStrictEqual(strings.toZigbee.map((c) => c.key.join()));
        });

        it("recalls a stored scene by label, switching music sync off first", async () => {
            const device = lights();
            const endpoint = device.getEndpoint(1);
            const label = Object.keys(stringLights.scenes).find((k) => stringLights.scenes[k] === 17);
            const {result} = await set(device, "scene", label, {music_sync: "ON"});
            expect(endpoint.write).toHaveBeenCalledWith("aqaraStringLights", {musicSync: 0}, {manufacturerCode: 0x115f});
            expect(endpoint.command).toHaveBeenCalledWith(
                "aqaraStringLights",
                "recallScene",
                {sceneId: 17},
                {manufacturerCode: 0x115f, disableDefaultResponse: true},
            );
            expect(result).toStrictEqual({state: {scene_id: 17, scene: "17 dynamic - rainbow (rainbow_fade)", music_sync: "OFF", state: "ON"}});
        });

        it("sends a custom effect and puts the brightness back", async () => {
            const device = lights();
            const endpoint = device.getEndpoint(1);
            const value = {effect: "comet", speed: 50, colors: ["#ff0000", "#0000ff"]};
            const {result} = await set(device, "custom_effect", JSON.stringify(value), {brightness: 100});
            expect(endpoint.write).not.toHaveBeenCalled();
            expect(endpoint.command).toHaveBeenNthCalledWith(
                1,
                "aqaraStringLights",
                "setScene",
                {scene: stringLights.encodeEffect("comet", 50, value.colors)},
                {manufacturerCode: 0x115f, disableDefaultResponse: true},
            );
            expect(endpoint.command).toHaveBeenNthCalledWith(
                2,
                "genLevelCtrl",
                "moveToLevel",
                {level: 100, transtime: 0, optionsMask: 0, optionsOverride: 0},
                {disableDefaultResponse: true},
            );
            expect(result.state).toStrictEqual({custom_effect: JSON.stringify(value), music_sync: "OFF", state: "ON"});
        });

        it("builds a pattern and shows as many color pickers as colors are in use", async () => {
            const device = lights();
            const endpoint = device.getEndpoint(1);
            const pattern = {mode: "gradient", effect: "none", colors: 2, color_1: "#ff0000", color_2: {hue: 120, saturation: 100}};
            const {result, deviceExposesChanged} = await set(device, "pattern", pattern);
            expect(device.meta.aqaraPatternColors).toBe(2);
            expect(deviceExposesChanged).toHaveBeenCalled();
            expect(endpoint.command).toHaveBeenCalledWith(
                "aqaraStringLights",
                "setScene",
                {
                    scene: stringLights.encodeStaticScene("gradient", [
                        {hue: 0, saturation: 100},
                        {hue: 120, saturation: 100},
                    ]),
                },
                {manufacturerCode: 0x115f, disableDefaultResponse: true},
            );
            expect(result.state.pattern).toMatchObject({color_1: {hue: 0, saturation: 100}, color_2: {hue: 120, saturation: 100}});
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            const composite = exposes.find((expose) => expose.property === "pattern") as {features: {property: string}[]};
            expect(composite.features.map((f) => f.property)).toStrictEqual(["mode", "effect", "speed", "colors", "color_1", "color_2"]);
        });
    });
});
