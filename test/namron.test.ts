import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import type {Fz} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Namron device_temperature", () => {
    const makeTempMsg = (currentTemperature: number): Fz.Message<"genDeviceTempCfg", undefined, ["attributeReport", "readResponse"]> => ({
        data: {currentTemperature},
        endpoint: null,
        device: null,
        meta: null,
        groupID: null,
        type: "readResponse",
        cluster: "genDeviceTempCfg",
        linkquality: 0,
    });

    it.each([
        {modelID: "4512767", manufacturerID: 4098, raw: 20, expected: 20},
        {modelID: "4512767", manufacturerID: 4714, raw: 800, expected: 8},
        {modelID: "4512789", manufacturerID: 4714, raw: 2800, expected: 28},
        {modelID: "4512792", manufacturerID: 4714, raw: 1000, expected: 10},
    ])("registers relaxed genDeviceTempCfg limits and scales $modelID (manuf $manufacturerID)", async ({modelID, manufacturerID, raw, expected}) => {
        const device = mockDevice({
            modelID,
            manufacturerName: "Namron AS",
            manufacturerID,
            powerSource: "Mains (single phase)",
            endpoints: [{ID: 1, inputClusters: ["genOnOff", "genDeviceTempCfg", "haElectricalMeasurement", "seMetering"]}],
        });
        const def = await findByDevice(device);
        const endpoint = device.getEndpoint(1);
        vi.spyOn(endpoint, "save").mockImplementation(() => {});
        endpoint.saveClusterAttributeKeyValue("haElectricalMeasurement", {
            acVoltageMultiplier: 1,
            acVoltageDivisor: 10,
            acCurrentMultiplier: 1,
            acCurrentDivisor: 1000,
            acPowerMultiplier: 1,
            acPowerDivisor: 10,
        });
        endpoint.saveClusterAttributeKeyValue("seMetering", {multiplier: 1, divisor: 100});
        await def.configure?.(device, endpoint, def);

        expect(device.customClusters.genDeviceTempCfg?.attributes.currentTemperature).toMatchObject({
            ID: 0x0000,
            min: -20000,
            max: 20000,
        });

        const fzConverter = def.fromZigbee.find((c) => c.cluster === "genDeviceTempCfg" && c.type.includes("readResponse"));
        expect(fzConverter).toBeDefined();

        const meta: Fz.Meta = {
            state: {},
            device,
            deviceExposesChanged: null,
        };
        expect(fzConverter.convert(def, makeTempMsg(raw), null, null, meta)).toEqual({device_temperature: expected});
    });
});
