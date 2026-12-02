import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import {floorLampSegmentPayload} from "../src/lib/lumi";
import type {Fz, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

const off = {r: 0, g: 0, b: 0};

describe("Aqara Floor Lamp T1 (LB-L18D)", () => {
    describe("segment payload", () => {
        it("switches all zones off with one run", () => {
            expect(floorLampSegmentPayload([{segment: 1, color: off}]).toString("hex")).toBe("0e00" + "0100a400030104" + "0f0110" + "81" + "a10912");
        });

        it("orders runs from the top zone down and merges equal neighbours", () => {
            // Zones 1-3 and 16-18 off, 4-15 one color
            const red = {r: 255, g: 0, b: 0};
            const payload = floorLampSegmentPayload(Array.from({length: 12}, (_, i) => ({segment: i + 4, color: red})));
            const body = payload.subarray(2);
            expect(payload.readUInt16LE(0)).toBe(body.length);
            expect(body.subarray(0, 11).toString("hex")).toBe("0100a400030104" + "0f0310" + "83");
            expect(body.subarray(11, 14).toString("hex")).toBe("a10903"); // top three off
            expect(body[14]).toBe(0xa2); // colored run
            expect(body.subarray(-5).toString("hex")).toBe("090c" + "a10903"); // 12 zones, then the bottom three off
        });

        it("rejects zones outside 1-18", () => {
            expect(() => floorLampSegmentPayload([{segment: 19, color: off}])).toThrow("Invalid segment");
            expect(() => floorLampSegmentPayload([{segment: 0, color: off}])).toThrow("Invalid segment");
        });

        it("rejects colors that are not RGB", () => {
            expect(() => floorLampSegmentPayload([{segment: 1, color: {r: 300, g: 0, b: 0}}])).toThrow("Invalid color");
        });
    });

    describe("definition", () => {
        const lamp = () => mockDevice({modelID: "lumi.models.4447_6207", endpoints: [{ID: 1}]});

        it("exposes scenes, zones, music mode and fade durations", async () => {
            const device = lamp();
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            const names = exposes.map((expose) => expose.name ?? expose.type);
            expect(names).not.toContain("effect");
            expect(names).toEqual(
                expect.arrayContaining([
                    "light",
                    "scene",
                    "segment_colors",
                    "audio",
                    "audio_effect",
                    "audio_sensitivity",
                    "off_on_duration",
                    "on_off_duration",
                ]),
            );
        });

        it("names the music mode effects", async () => {
            const device = lamp();
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            const effect = exposes.find((expose) => expose.name === "audio_effect") as {values?: string[]};
            expect(effect.values).toStrictEqual(["stretch", "pulse", "dash", "flash"]);
        });

        it("starts a scene without waiting for a default response", async () => {
            const device = lamp();
            const definition = await findByDevice(device);
            const endpoint = device.getEndpoint(1);
            const converter = definition.toZigbee.find((c) => c.key?.includes("scene")) as Tz.Converter;
            await expect(converter.convertSet?.(endpoint, "scene", 7, {} as Tz.Meta)).resolves.toStrictEqual({state: {scene: 7}});
            expect(endpoint.command).toHaveBeenCalledWith(
                "aqaraFloorLamp",
                "startScene",
                {scene: 7},
                {manufacturerCode: 0x115f, disableDefaultResponse: true},
            );
            await expect(converter.convertSet?.(endpoint, "scene", 48, {} as Tz.Meta)).rejects.toThrow("scene must be 0-47");
        });

        it("publishes no scene while none runs", async () => {
            const device = lamp();
            const definition = await findByDevice(device);
            const converter = definition.fromZigbee.find((c) => c.cluster === "aqaraFloorLamp") as Fz.Converter;
            // @ts-expect-error mock message
            expect(await converter.convert(definition, {data: {activeScene: 1}}, vi.fn(), {}, {})).toStrictEqual({scene: 1});
            // @ts-expect-error mock message
            expect(await converter.convert(definition, {data: {activeScene: 0xff}}, vi.fn(), {}, {})).toStrictEqual({scene: null});
        });
    });
});
