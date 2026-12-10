import {beforeEach, describe, expect, it} from "vitest";
import {definitions} from "../src/devices/heatzy";
import {prepareDefinition} from "../src/index";
import type {Fz, KeyValueAny} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Heatzy Micro Duo", () => {
    let device: ReturnType<typeof mockDevice>;
    const definition = prepareDefinition(definitions[0]);

    beforeEach(() => {
        device = mockDevice({
            modelID: "micro-duo",
            manufacturerName: "Heatzy",
            endpoints: [
                {ID: 1, inputClusterIDs: [0xfc00]},
                {ID: 10, inputClusters: ["genOnOff", "genDeviceTempCfg", "genAlarms", "haElectricalMeasurement", "seMetering"]},
                {ID: 11, inputClusterIDs: [0xfc01]},
            ],
        });
    });

    const runFz = (cluster: string, type: string, data: KeyValueAny) => {
        const endpoint = device.getEndpoint(10);
        const message = {data, endpoint, type, cluster, device, meta: {}, groupID: 0, linkquality: 100} as unknown as Fz.Message;
        const meta = {state: {}, device, deviceExposesChanged: null} as unknown as Fz.Meta;
        return definition.fromZigbee
            .filter((converter) => converter.cluster === cluster && converter.type.includes(type))
            .reduce(
                (result, converter) =>
                    Object.assign(
                        result,
                        converter.convert(definition, message, () => {}, {}, meta),
                    ),
                {},
            );
    };

    it("exposes controls and measurements in the intended order", () => {
        expect(definition.exposes.map((expose) => expose.name ?? expose.type)).toEqual([
            "switch",
            "pilot_wire_mode",
            "power",
            "energy",
            "device_temperature",
            "overheat_threshold",
            "power_overload_threshold",
            "last_alarm",
            "ble_ota",
            "ble_ota_status",
        ]);
    });

    it("decodes live temperature and both standard protection thresholds", () => {
        expect(runFz("genDeviceTempCfg", "attributeReport", {currentTemperature: 49})).toMatchObject({device_temperature_relay: 49});
        expect(runFz("genDeviceTempCfg", "readResponse", {highTempThres: 80})).toMatchObject({overheat_threshold: 80});
        expect(runFz("haElectricalMeasurement", "readResponse", {acActivePowerOverload: 3150})).toMatchObject({
            power_overload_threshold: 3150,
        });
    });

    it("decodes power and cumulative energy with the device scaling factors", () => {
        const endpoint = device.getEndpoint(10);
        endpoint.saveClusterAttributeKeyValue("haElectricalMeasurement", {acPowerMultiplier: 1, acPowerDivisor: 1});
        endpoint.saveClusterAttributeKeyValue("seMetering", {multiplier: 1, divisor: 1000});
        expect(runFz("haElectricalMeasurement", "attributeReport", {activePower: 996})).toMatchObject({power_relay: 996});
        expect(runFz("seMetering", "attributeReport", {currentSummDelivered: 89550})).toMatchObject({energy_relay: 89.55});
    });

    it("maps only the device's overload and overheat alarm notifications", () => {
        expect(runFz("genAlarms", "commandAlarm", {alarmcode: 0x02, clusterid: 0x0b04})).toEqual({last_alarm: "power_overload"});
        expect(runFz("genAlarms", "commandAlarm", {alarmcode: 0x01, clusterid: 0x0002})).toEqual({last_alarm: "overheat"});
        expect(runFz("genAlarms", "commandAlarm", {alarmcode: 0x02, clusterid: 0x0002})).toEqual({});
    });

    it("reads measurement scaling and both thresholds during configuration", async () => {
        const endpoint = device.getEndpoint(10);
        await definition.configure(device, device.getEndpoint(1), definition);
        expect(endpoint.read).toHaveBeenCalledWith("haElectricalMeasurement", ["acPowerMultiplier", "acPowerDivisor", "activePower"]);
        expect(endpoint.read).toHaveBeenCalledWith("seMetering", ["multiplier", "divisor", "currentSummDelivered"]);
        expect(endpoint.read).toHaveBeenCalledWith("genDeviceTempCfg", ["highTempThres"]);
        expect(endpoint.read).toHaveBeenCalledWith("haElectricalMeasurement", ["acActivePowerOverload"]);
    });
});
