import {describe, expect, it, vi} from "vitest";
import {definitions} from "../src/devices/zigbeetlc";
import {findByDevice, prepareDefinition} from "../src/index";
import type {Definition, Expose, Fz, KeyValueAny, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

function getDefinition(model: string): Definition {
    const definition = definitions.find((candidate) => candidate.model === model);
    if (!definition) throw new Error(`Missing ZigbeeTLc definition for ${model}`);
    return prepareDefinition(definition);
}

function exposeNames(definition: Definition, device: ReturnType<typeof mockDevice>): string[] {
    const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
    return exposes.map((expose: Expose) => expose.name);
}

function convert(definition: Definition, cluster: string, data: KeyValueAny): KeyValueAny {
    const result: KeyValueAny = {};
    for (const converter of definition.fromZigbee.filter((c) => c.cluster === cluster && c.type.includes("attributeReport"))) {
        const message = {data, type: "attributeReport", cluster, endpoint: {ID: 1}} as unknown as Parameters<typeof converter.convert>[1];
        Object.assign(result, converter.convert(definition, message, () => {}, {}, {} as Fz.Meta) ?? {});
    }
    return result;
}

describe("ZigbeeTLc ZG-223Z-z", () => {
    it("resolves by model ID and exposes the rain and light settings", async () => {
        const device = mockDevice({
            modelID: "ZG-223Z-z",
            manufacturerName: "HOBEIAN",
            endpoints: [{ID: 1, inputClusters: ["genBasic", "genPowerCfg", "msRelativeHumidity", "hvacDehumidificationCtrl"]}],
        });
        const definition = await findByDevice(device);

        expect(definition.model).toBe("ZG-223Z-z");
        expect(exposeNames(definition, device)).toEqual(
            expect.arrayContaining([
                "rain",
                "rain_level",
                "rain_threshold",
                "rain_hysteresis",
                "rain_remote_control",
                "illuminance",
                "light_level",
                "illuminance_threshold",
                "rain_level_calibration",
                "measurement_interval",
            ]),
        );
        expect(exposeNames(definition, device)).not.toContain("humidity");
    });

    it("reports rain while dehumidCooling is above 0", () => {
        const definition = getDefinition("ZG-223Z-z");

        expect(convert(definition, "hvacDehumidificationCtrl", {dehumidCooling: 20})).toEqual({rain: true});
        expect(convert(definition, "hvacDehumidificationCtrl", {dehumidCooling: 0})).toEqual({rain: false});
    });

    it("reports the rain sensor wetness as rain_level", () => {
        const definition = getDefinition("ZG-223Z-z");

        expect(convert(definition, "msRelativeHumidity", {measuredValue: 4250})).toEqual({rain_level: 42.5});
    });

    it("writes rain settings to the Dehumidification Control cluster", async () => {
        const device = mockDevice({modelID: "ZG-223Z-z", endpoints: [{ID: 1, inputClusters: ["hvacDehumidificationCtrl"]}]});
        const definition = await findByDevice(device);
        const endpoint = device.getEndpoint(1);
        const meta = {device, mapped: definition, options: {}, state: {}, publish: () => {}};

        for (const [key, value] of [
            ["rain_threshold", 60],
            ["rain_hysteresis", 5],
            ["rain_remote_control", "ON"],
        ] as const) {
            const converter = definition.toZigbee.find((c) => c.key?.includes(key));
            await converter?.convertSet?.(endpoint, key, value, {...meta, message: {[key]: value}} as unknown as Tz.Meta);
        }

        const calls = vi.mocked(endpoint.write).mock.calls;
        expect(calls.map((call) => [call[0], call[1]])).toEqual([
            ["hvacDehumidificationCtrl", {rhDehumidSetpoint: 60}],
            ["hvacDehumidificationCtrl", {dehumidHysteresis: 5}],
            ["hvacDehumidificationCtrl", {dehumidLockout: 1}],
        ]);
    });
});
