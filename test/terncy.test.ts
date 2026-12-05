import {describe, expect, it} from "vitest";
import {definitions} from "../src/devices/terncy";
import {findByDevice, prepareDefinition} from "../src/index";
import type {Definition, Fz, Tz} from "../src/lib/types";
import {assertArray} from "../src/lib/utils";
import {mockDevice} from "./utils";

function getDefinition(model: string): Definition {
    const definition = definitions.find((candidate) => candidate.model === model);
    if (!definition) throw new Error(`Missing Terncy definition for ${model}`);
    return prepareDefinition(definition);
}

// Synthetic fixtures test the proposed profile, not hardware compatibility.
function dimmer(modelID: string, manufacturerName = "Xiaoyan") {
    return mockDevice({
        modelID,
        manufacturerName,
        endpoints: [{ID: 1, inputClusters: ["genBasic", "genOnOff", "genLevelCtrl", "lightingColorCtrl"]}],
    });
}

describe("Terncy DIM004 review profile", () => {
    it("matches DIM004 separately from DIM003 and requires the manufacturer", async () => {
        expect((await findByDevice(dimmer("DIM004")))?.model).toBe("DIM004");
        expect((await findByDevice(dimmer("DIM003")))?.model).toBe("DIM003");
        expect((await findByDevice(dimmer("DIM004", "Other")))?.model).not.toBe("DIM004");
    });

    it("adds DIM003 light configuration with DIM004-specific current limits", () => {
        const definition = getDefinition("DIM004");
        assertArray(definition.exposes);
        expect(definition.exposes).toHaveLength(7);
        for (const key of [
            "startup_depth_calibration",
            "color_temperature_range_min_kelvin",
            "color_temperature_range_max_kelvin",
            "color_temperature_io_reversed",
            "light_up_curve",
        ]) {
            expect(definition.toZigbee.some((converter) => converter.key?.includes(key))).toBe(true);
        }
        const light = definition.exposes.find((expose) => expose.type === "light");
        expect(light.type).toBe("light");
        expect(light.features.map((feature) => feature.property)).toEqual(["state", "brightness", "color_temp"]);
        // Inherited DIM003 range for review; this is not a DIM004 hardware measurement.
        expect(light.features.find((feature) => feature.property === "color_temp")).toMatchObject({
            value_min: 142,
            value_max: 625,
        });
        for (const key of ["color_temp_startup", "effect", "power_on_behavior"]) {
            expect(definition.toZigbee.some((converter) => converter.key?.includes(key))).toBe(false);
        }
    });

    it.each([
        ["genOnOff", {onOff: 1}, {state: "ON"}],
        ["genLevelCtrl", {currentLevel: 128}, {brightness: 128}],
        ["lightingColorCtrl", {colorTemperature: 300}, {color_temp: 300}],
    ])("decodes %s reports through the standard converters", (cluster, data, expected) => {
        const definition = getDefinition("DIM004");
        const device = dimmer("DIM004");
        const converter = definition.fromZigbee.find((candidate) => candidate.cluster === cluster && candidate.type.includes("attributeReport"));
        expect(converter).toBeDefined();
        const result = converter.convert(
            definition,
            {
                data,
                type: "attributeReport",
                cluster,
                endpoint: device.getEndpoint(1),
                device,
                meta: {rawData: Buffer.alloc(0)},
                groupID: 0,
                linkquality: 100,
            } as Fz.Message<"genOnOff" | "genLevelCtrl" | "lightingColorCtrl", undefined, "attributeReport">,
            () => {},
            {},
            {device, state: {}, deviceExposesChanged: () => {}},
        );
        expect(result).toMatchObject(expected);
    });

    it("configures standard reporting without proprietary writes", async () => {
        const device = dimmer("DIM004");
        const endpoint = device.getEndpoint(1);
        const coordinator = dimmer("coordinator").getEndpoint(1);
        const definition = getDefinition("DIM004");
        await definition.configure(device, coordinator, definition);

        for (const cluster of ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]) {
            expect(endpoint.bind).toHaveBeenCalledWith(cluster, coordinator);
            expect(endpoint.configureReporting).toHaveBeenCalledWith(cluster, expect.any(Array));
        }
        expect(endpoint.command).not.toHaveBeenCalled();
        expect(endpoint.write).not.toHaveBeenCalled();
    });

    it("limits DIM004 current to the official app range, without writing a default", async () => {
        const definition = getDefinition("DIM004");
        assertArray(definition.exposes);
        expect(definition.exposes.find((expose) => expose.property === "rated_max_current_ma")).toMatchObject({
            value_min: 100,
            value_max: 1000,
            value_step: 10,
        });
        const device = dimmer("DIM004");
        const endpoint = device.getEndpoint(1);
        const converter = definition.toZigbee.find((candidate) => candidate.key?.includes("rated_max_current_ma"));
        expect(converter).toBeDefined();
        const meta = {state: {}, device, mapped: definition} as Parameters<NonNullable<Tz.Converter["convertSet"]>>[3];
        for (const value of [100, 1000]) {
            await converter.convertSet(endpoint, "rated_max_current_ma", value, meta);
            expect(endpoint.command).toHaveBeenLastCalledWith(
                "terncyDimmerPower",
                "powerCalibration",
                {mode: 0, current: value, reserved: 0},
                {manufacturerCode: 0x1228, disableDefaultResponse: false},
            );
        }
        endpoint.command.mockClear();
        for (const value of [99, 1001, 1188, 4950, 105, 100.1, Number.NaN, "", null, true]) {
            await expect(converter.convertSet(endpoint, "rated_max_current_ma", value, meta)).rejects.toThrow();
        }
        expect(endpoint.command).not.toHaveBeenCalled();
        expect(endpoint.write).not.toHaveBeenCalled();
    });

    it.each([
        ["startup_depth_calibration", 200, "command", "adjustStartLevel", {level: 200}],
        ["color_temperature_range_min_kelvin", 2000, "command", "setColorTempRange", {min: 143, max: 500}],
        ["color_temperature_io_reversed", true, "write", undefined, {xyRevertColorTempGpio: true}],
        ["light_up_curve", "slow_start", "write", undefined, {xyLightUpCurve: 2}],
    ])("encodes %s using the DIM003 protocol without scaling non-power values", async (key, value, operation, command, payload) => {
        const definition = getDefinition("DIM004");
        const device = dimmer("DIM004");
        const endpoint = device.getEndpoint(1);
        const converter = definition.toZigbee.find((candidate) => candidate.key?.includes(key));
        const meta = {state: {}, device, mapped: definition} as Parameters<NonNullable<Tz.Converter["convertSet"]>>[3];
        await converter.convertSet(endpoint, key, value, meta);
        const options = {manufacturerCode: 0x1228, disableDefaultResponse: false};
        if (operation === "command") {
            expect(endpoint.command).toHaveBeenCalledWith("terncyDimmerLightEffect", command, payload, options);
            expect(endpoint.write).not.toHaveBeenCalled();
        } else {
            expect(endpoint.write).toHaveBeenCalledWith("terncyDimmerLightEffect", payload, options);
            expect(endpoint.command).not.toHaveBeenCalled();
        }
    });

    it.each([
        ["startup_depth_calibration", -1],
        ["startup_depth_calibration", 5001],
        ["color_temperature_range_min_kelvin", 8000],
        ["color_temperature_range_max_kelvin", 1500],
        ["color_temperature_io_reversed", "invalid"],
        ["light_up_curve", "invalid"],
    ])("rejects invalid %s before any device write", async (key, value) => {
        const definition = getDefinition("DIM004");
        const device = dimmer("DIM004");
        const endpoint = device.getEndpoint(1);
        const converter = definition.toZigbee.find((candidate) => candidate.key?.includes(key as string));
        const meta = {state: {}, device, mapped: definition} as Parameters<NonNullable<Tz.Converter["convertSet"]>>[3];
        await expect(converter.convertSet(endpoint, key as string, value, meta)).rejects.toThrow();
        expect(endpoint.command).not.toHaveBeenCalled();
        expect(endpoint.write).not.toHaveBeenCalled();
    });

    it("rejects coerced numeric inputs and invalid cached temperature limits without writing", async () => {
        const definition = getDefinition("DIM004");
        const device = dimmer("DIM004");
        const endpoint = device.getEndpoint(1);
        for (const key of ["startup_depth_calibration", "color_temperature_range_min_kelvin"]) {
            const converter = definition.toZigbee.find((candidate) => candidate.key?.includes(key));
            for (const value of [null, "", false, true, [], 0.2]) {
                const meta = {state: {}, device, mapped: definition} as Parameters<NonNullable<Tz.Converter["convertSet"]>>[3];
                await expect(converter.convertSet(endpoint, key, value, meta)).rejects.toThrow();
            }
        }
        const converter = definition.toZigbee.find((candidate) => candidate.key?.includes("color_temperature_range_max_kelvin"));
        for (const value of [null, 0, Number.POSITIVE_INFINITY, "", false]) {
            const meta = {state: {color_temperature_range_min_kelvin: value}, device, mapped: definition} as Parameters<
                NonNullable<Tz.Converter["convertSet"]>
            >[3];
            await expect(converter.convertSet(endpoint, "color_temperature_range_max_kelvin", 7000, meta)).rejects.toThrow();
        }
        expect(endpoint.command).not.toHaveBeenCalled();
        expect(endpoint.write).not.toHaveBeenCalled();
    });

    it("preserves DIM003's existing proprietary controls", () => {
        const definition = getDefinition("DIM003");
        assertArray(definition.exposes);
        expect(definition.exposes.find((expose) => expose.property === "rated_max_current_ma")).toMatchObject({value_min: 120, value_max: 4950});
        expect(definition.toZigbee.some((converter) => converter.key?.includes("rated_max_current_ma"))).toBe(true);
        expect(definition.toZigbee.some((converter) => converter.key?.includes("light_up_curve"))).toBe(true);
    });
});

function resolvedExposes(definition: Definition) {
    const exposes = typeof definition.exposes === "function" ? definition.exposes({isDummyDevice: true}, {}) : (definition.exposes ?? []);
    assertArray(exposes);
    return exposes;
}

function endpointDevice(modelID: string, endpointIds: number[], inputClusters: string[]) {
    return mockDevice({
        modelID,
        manufacturerName: "Xiaoyan",
        endpoints: endpointIds.map((Id) => ({ID: Id, inputClusters})),
    });
}

function convertAttribute(
    definition: Definition,
    cluster: string,
    data: Record<string, unknown>,
    device = endpointDevice(definition.model, [1], ["genBinaryInput", "genOnOff", "genPowerCfg"]),
    endpointId = 1,
) {
    const converter = definition.fromZigbee.find((candidate) => candidate.cluster === cluster && candidate.type.includes("attributeReport"));
    expect(converter).toBeDefined();
    return converter.convert(
        definition,
        {
            data,
            type: "attributeReport",
            cluster,
            endpoint: device.getEndpoint(endpointId),
            device,
            meta: {rawData: Buffer.alloc(0)},
            groupID: 0,
            linkquality: 100,
        } as Fz.Message<"genBinaryInput" | "manuSpecificClusterAduroSmart", undefined, "attributeReport">,
        () => {},
        {},
        {device, state: {}, deviceExposesChanged: () => {}},
    );
}

function convertRaw(definition: Definition, data: number[], endpointId = 1) {
    const device = endpointDevice(definition.model, [1, 2, 3, 4], ["genOnOff"]);
    const converter = definition.fromZigbee.find((candidate) => candidate.cluster === "manuSpecificClusterAduroSmart" && candidate.type === "raw");
    expect(converter).toBeDefined();
    return converter.convert(
        definition,
        {
            data,
            type: "raw",
            cluster: "manuSpecificClusterAduroSmart",
            endpoint: device.getEndpoint(endpointId),
            device,
            meta: {rawData: Buffer.from(data)},
            groupID: 0,
            linkquality: 100,
        } as Fz.Message<"manuSpecificClusterAduroSmart", undefined, "raw">,
        () => {},
        {},
        {device, state: {}, deviceExposesChanged: () => {}},
    );
}

describe("Terncy review fixes", () => {
    it.each([
        ["TERNCY-WS01-S2", 2, "l2"],
        ["TERNCY-WS07-D3", 2, "l2"],
    ])("decodes %s operation_mode from 0/1 and boolean reports on %s", (model, endpointId, endpointName) => {
        const definition = getDefinition(model);
        const device = endpointDevice(model, [1, 2, 3], ["genOnOff"]);
        expect(convertAttribute(definition, "manuSpecificClusterAduroSmart", {cfgSwPureInput: 0}, device, endpointId)).toEqual({
            [`operation_mode_${endpointName}`]: "control_relay",
        });
        expect(convertAttribute(definition, "manuSpecificClusterAduroSmart", {cfgSwPureInput: 1}, device, endpointId)).toEqual({
            [`operation_mode_${endpointName}`]: "wireless",
        });
        expect(convertAttribute(definition, "manuSpecificClusterAduroSmart", {cfgSwPureInput: false}, device, endpointId)).toEqual({
            [`operation_mode_${endpointName}`]: "control_relay",
        });
        expect(convertAttribute(definition, "manuSpecificClusterAduroSmart", {cfgSwPureInput: true}, device, endpointId)).toEqual({
            [`operation_mode_${endpointName}`]: "wireless",
        });
    });

    it("exposes SD01 battery with percentage reporting and without a direction property", async () => {
        const definition = getDefinition("TERNCY-SD01");
        const properties = resolvedExposes(definition).map((expose) => expose.property);
        expect(properties).toContain("battery");
        expect(properties).not.toContain("direction");
        expect(definition.meta?.battery?.dontDividePercentage).toBe(true);
        const device = endpointDevice("TERNCY-SD01", [1], ["genPowerCfg"]);
        const endpoint = device.getEndpoint(1);
        await definition.configure(device, endpointDevice("coordinator", [1], ["genPowerCfg"]).getEndpoint(1), definition);
        expect(endpoint.bind).toHaveBeenCalledWith("genPowerCfg", expect.anything());
        expect(endpoint.configureReporting).toHaveBeenCalledWith(
            "genPowerCfg",
            expect.arrayContaining([expect.objectContaining({attribute: "batteryPercentageRemaining"})]),
        );
    });

    it.each([
        ["TERNCY-WS01-S1", ["l1"]],
        ["TERNCY-WS01-D1", ["l1"]],
        ["TERNCY-WS01-S2", ["l1", "l2"]],
        ["TERNCY-WS01-D3", ["l1", "l2", "l3"]],
        ["TERNCY-WS01-S4", ["l1", "l2", "l3", "l4"]],
    ])("limits %s actions to %j", (model, endpoints) => {
        const definition = getDefinition(model);
        const action = resolvedExposes(definition).find((expose) => expose.property === "action");
        const values = (action as {values: string[]}).values;
        const base = ["single", "double", "triple", "quadruple", "5_click", "6_click", "7_click", "hold", "release"];
        expect(values).toEqual(endpoints.flatMap((endpoint) => base.map((name) => `${name}_${endpoint}`)));
    });

    it("ignores short WS07 click and hold frames instead of publishing NaN", () => {
        const definition = getDefinition("TERNCY-WS07-D3");
        const header = [0x0d, 0x28, 0x12, 0x00];
        expect(convertRaw(definition, [...header, 0x00, 0x00])).toBeUndefined();
        expect(convertRaw(definition, [...header, 0x00, 0x00, 0x01], 2)).toEqual({action: "single_l2"});
        expect(convertRaw(definition, [...header, 0x29, 0x02, 0x00])).toBeUndefined();
        expect(convertRaw(definition, [...header, 0x29, 0x02, 0x00, 0x10, 0x01], 3)).toEqual({
            action: "hold_l3",
            action_duration: 0x0110,
        });
    });

    it("configures LS01 onOff reporting after bind", async () => {
        const definition = getDefinition("TERNCY-LS01");
        const device = endpointDevice("TERNCY-LS01", [1], ["genOnOff"]);
        const endpoint = device.getEndpoint(1);
        const coordinator = endpointDevice("coordinator", [1], ["genOnOff"]).getEndpoint(1);
        await definition.configure(device, coordinator, definition);
        expect(endpoint.bind).toHaveBeenCalledWith("genOnOff", coordinator);
        expect(endpoint.configureReporting).toHaveBeenCalledWith("genOnOff", [
            {attribute: "onOff", minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 0},
        ]);
    });
});
