import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import * as tuya from "../src/lib/tuya";
import {createTuyaLedColorSupport} from "../src/lib/tuya/ledColor";
import type {Fz, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

const switchProfiles = [
    {manufacturerName: "_TZE284_u15pabbc", model: "MG-AU01ZLPV01-NoMeter", gangCount: 1},
    {manufacturerName: "_TZE284_rip8l748", model: "MG-AU02ZLPV01-NoMeter", gangCount: 2},
    {manufacturerName: "_TZE284_5w50la7i", model: "MG-AU03ZLPV01-NoMeter", gangCount: 3},
    {manufacturerName: "_TZE284_kap2fwgs", model: "MG-AU04ZLPV01-NoMeter", gangCount: 4},
    {manufacturerName: "_TZE284_kgidynmc", model: "MG-AU05ZLPV01-NoMeter", gangCount: 5},
    {manufacturerName: "_TZE284_qywu19uu", model: "MG-AU06ZLPV01-NoMeter", gangCount: 6},
] as const;

describe("Tuya LED color support", () => {
    it.each(switchProfiles)("registers the $gangCount-gang profile $manufacturerName", async ({manufacturerName, model, gangCount}) => {
        const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);

        expect(definition.model).toBe(model);
        expect(definition.vendor).toBe("Oz Smart Things");
        expect(definition.endpoint?.(device)).toEqual(Object.fromEntries(Array.from({length: gangCount}, (_, index) => [`l${index + 1}`, 1])));
        expect(definition.toZigbee.some((converter) => converter.key?.includes(`l${gangCount}_off_brightness`))).toBe(true);
        expect(definition.toZigbee.some((converter) => converter.key?.includes(`l${gangCount + 1}_off_brightness`))).toBe(false);
    });

    it("adds DP107 color controls to the existing one-gang fingerprint", async () => {
        const device = mockDevice({
            modelID: "TS0601",
            manufacturerName: "_TZE284_xnwxmj8z",
            endpoints: [{ID: 1}],
        });
        const definition = await findByDevice(device);

        expect(definition.model).toBe("MG-ZG01W");
        expect(definition.toZigbee.some((converter) => converter.key?.includes("l1_on_color"))).toBe(true);
    });

    it("keeps the existing six-gang DP107 definition instead of registering a duplicate", async () => {
        const device = mockDevice({
            modelID: "TS0601",
            manufacturerName: "_TZE284_hbxadcl0",
            endpoints: [{ID: 1}],
        });
        const definition = await findByDevice(device);

        expect(definition.model).toBe("TS0601_6gang_switch_2");
        expect(definition.endpoint?.(device)).toHaveProperty("button_6", 1);
        if (!Array.isArray(definition.exposes)) {
            throw new Error("Six-gang exposes are not an array");
        }
        expect(definition.exposes.some((expose) => expose.endpoint === "button_6" && expose.property === "color_button_6")).toBe(true);
    });

    it("decodes reported blocks and changes only the requested block", async () => {
        const device = mockDevice({
            modelID: "TS0601",
            manufacturerName: "_TZE284_rip8l748",
            ieeeAddr: "0x0000000000000002",
            endpoints: [{ID: 1}],
        });
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        const fromZigbee = definition.fromZigbee.find((converter) => converter !== tuya.fz.datapoints);
        const toZigbee = definition.toZigbee.find((converter) => converter.key?.includes("l2_off_color"));
        if (!fromZigbee || !toZigbee?.convertSet) {
            throw new Error("LED color converters are missing");
        }

        const payload = Buffer.from([1, 50, 0, 2, 3, 232, 0, 0, 0, 0, 0, 75, 0, 241, 3, 232, 20, 0, 130, 3, 232]);
        const message: Fz.Message<"manuSpecificTuya", undefined, ["commandDataReport", "commandDataResponse"]> = {
            data: {dpValues: [tuya.dpValueFromRaw(107, payload)]},
            device,
            endpoint,
            type: "commandDataReport",
            cluster: "manuSpecificTuya",
            meta: {zclTransactionSequenceNumber: 1},
        };
        const decoded = await fromZigbee.convert(definition, message, vi.fn(), {}, {device, state: {}, deviceExposesChanged: vi.fn()});

        expect(decoded).toMatchObject({
            l1_on_color: "red",
            l1_on_brightness: 50,
            l1_off_color: "white",
            l1_off_brightness: 0,
            l2_on_color: "blue",
            l2_on_brightness: 75,
            l2_off_color: "green",
            l2_off_brightness: 20,
        });

        const meta: Tz.Meta = {
            message: {},
            device,
            mapped: definition,
            options: {},
            state: {},
            endpoint_name: "l2",
            publish: vi.fn(),
            deviceExposesChanged: vi.fn(),
        };
        await toZigbee.convertSet(endpoint, "l2_off_color", "red", meta);

        const updatedPayload = Buffer.from(payload);
        Buffer.from([20, 0, 2, 3, 232]).copy(updatedPayload, 16);
        expect(endpoint.command).toHaveBeenCalledWith(
            "manuSpecificTuya",
            "dataRequest",
            expect.objectContaining({dpValues: [tuya.dpValueFromRaw(107, updatedPayload)]}),
            {disableDefaultResponse: true},
        );
    });

    it("preserves reported LED settings from device state when the raw payload cache is empty", async () => {
        const device = mockDevice({
            modelID: "TS0601",
            manufacturerName: "_TZE284_rip8l748",
            ieeeAddr: "0x0000000000000004",
            endpoints: [{ID: 1}],
        });
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        const toZigbee = definition.toZigbee.find((converter) => converter.key?.includes("l2_off_color"));
        if (!toZigbee?.convertSet) {
            throw new Error("LED color setter is missing");
        }

        const state = {
            l1_on_color: "red",
            l1_on_brightness: 50,
            l1_off_color: "white",
            l1_off_brightness: 0,
            l2_on_color: "blue",
            l2_on_brightness: 75,
            l2_off_color: "green",
            l2_off_brightness: 20,
        };
        const meta: Tz.Meta = {
            message: {},
            device,
            mapped: definition,
            options: {},
            state,
            endpoint_name: "l2",
            publish: vi.fn(),
            deviceExposesChanged: vi.fn(),
        };

        await toZigbee.convertSet(endpoint, "l2_off_color", "red", meta);

        const expectedPayload = Buffer.from([1, 50, 0, 2, 3, 232, 0, 0, 0, 0, 0, 75, 0, 241, 3, 232, 20, 0, 2, 3, 232]);
        expect(endpoint.command).toHaveBeenCalledWith(
            "manuSpecificTuya",
            "dataRequest",
            expect.objectContaining({dpValues: [tuya.dpValueFromRaw(107, expectedPayload)]}),
            {disableDefaultResponse: true},
        );
    });

    it("queries the device instead of overwriting unknown LED settings", async () => {
        const device = mockDevice({
            modelID: "TS0601",
            manufacturerName: "_TZE284_rip8l748",
            ieeeAddr: "0x0000000000000005",
            endpoints: [{ID: 1}],
        });
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        const toZigbee = definition.toZigbee.find((converter) => converter.key?.includes("l2_off_color"));
        if (!toZigbee?.convertSet) {
            throw new Error("LED color setter is missing");
        }

        const meta: Tz.Meta = {
            message: {},
            device,
            mapped: definition,
            options: {},
            state: {},
            endpoint_name: "l2",
            publish: vi.fn(),
            deviceExposesChanged: vi.fn(),
        };

        await expect(toZigbee.convertSet(endpoint, "l2_off_color", "red", meta)).rejects.toThrow(
            "Requested current LED settings; wait for the DP107 report and retry",
        );
        expect(endpoint.command).toHaveBeenCalledTimes(1);
        expect(endpoint.command).toHaveBeenCalledWith("manuSpecificTuya", "dataQuery", {});
    });

    it("supports configurable datapoints, key prefixes, and color palettes", async () => {
        const device = mockDevice({
            modelID: "TS0601",
            manufacturerName: "_TZE284_rip8l748",
            ieeeAddr: "0x0000000000000003",
            endpoints: [{ID: 1}],
        });
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        const support = createTuyaLedColorSupport({
            datapoint: 42,
            gangCount: 2,
            endpointPrefix: "button_",
            colors: {red: [2, 1000], cyan: [180, 1000]},
        });
        const meta: Tz.Meta = {
            message: {},
            device,
            mapped: definition,
            options: {},
            state: {
                button_1_on_color: "red",
                button_1_on_brightness: 100,
                button_1_off_color: "red",
                button_1_off_brightness: 0,
                button_2_on_color: "red",
                button_2_on_brightness: 100,
                button_2_off_color: "red",
                button_2_off_brightness: 0,
            },
            endpoint_name: "button_2",
            publish: vi.fn(),
            deviceExposesChanged: vi.fn(),
        };
        const converter = support.toZigbee;
        if (!converter.convertSet) {
            throw new Error("LED color setter is missing");
        }

        expect(converter.key).toContain("button_2_on_color");
        await converter.convertSet(endpoint, "button_2_on_color", "cyan", meta);

        const expectedPayload = Buffer.from([1, 100, 0, 2, 3, 232, 0, 0, 2, 3, 232, 100, 0, 180, 3, 232, 0, 0, 2, 3, 232]);
        expect(endpoint.command).toHaveBeenCalledWith(
            "manuSpecificTuya",
            "dataRequest",
            expect.objectContaining({dpValues: [tuya.dpValueFromRaw(42, expectedPayload)]}),
            {disableDefaultResponse: true},
        );
    });
});
