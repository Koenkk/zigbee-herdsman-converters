import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import type {Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

const lamp = () => mockDevice({modelID: "lumi.models.4447_6207", endpoints: [{ID: 1}]});

const setSegments = async (value: unknown) => {
    const device = lamp();
    const definition = await findByDevice(device);
    const endpoint = device.getEndpoint(1);
    const converter = definition.toZigbee.find((c) => c.key?.includes("segment_colors")) as Tz.Converter;
    await converter.convertSet?.(endpoint, "segment_colors", value, {} as Tz.Meta);
    return endpoint;
};

describe("Aqara Floor Lamp T1 (LB-L18D) segment_colors", () => {
    it("switches all zones off with one run", async () => {
        const endpoint = await setSegments([{segment: 1, color: {r: 0, g: 0, b: 0}}]);
        expect(endpoint.command).toHaveBeenCalledWith(
            "manuSpecificLumiLight",
            "setSegmentColors",
            {data: Buffer.from("0e000100a40003010" + "40f0110" + "81a10912", "hex")},
            {manufacturerCode: 0x115f, disableDefaultResponse: true},
        );
    });

    it("orders runs from the top zone down and merges equal neighbours", async () => {
        const red = {r: 255, g: 0, b: 0};
        const endpoint = await setSegments(Array.from({length: 12}, (_, i) => ({segment: i + 4, color: red})));
        // biome-ignore lint/suspicious/noExplicitAny: mock access
        const data: Buffer = (endpoint.command as any).mock.calls[0][2].data;
        const body = data.subarray(2);
        expect(data.readUInt16LE(0)).toBe(body.length);
        expect(body.subarray(0, 11).toString("hex")).toBe("0100a400030104" + "0f0310" + "83");
        expect(body.subarray(11, 14).toString("hex")).toBe("a10903"); // zones 16-18 off
        expect(body[14]).toBe(0xa2); // zones 4-15 red
        expect(body.subarray(-5).toString("hex")).toBe("090c" + "a10903"); // 12 zones, then zones 1-3 off
    });

    it("rejects invalid input", async () => {
        await expect(setSegments([{segment: 19, color: {r: 0, g: 0, b: 0}}])).rejects.toThrow("Invalid segment");
        await expect(setSegments([{segment: 1, color: {r: 300, g: 0, b: 0}}])).rejects.toThrow("Invalid color");
    });
});
