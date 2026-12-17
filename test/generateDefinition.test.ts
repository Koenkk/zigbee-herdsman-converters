import {describe, expect, test, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {HA_PROFILE_ID} from "zigbee-herdsman/dist/zspec/consts";
import {ENDPOINT_DEVICE_TYPE} from "zigbee-herdsman/dist/zspec/zcl/definition/consts";
import {findByDevice, generateExternalDefinitionSource} from "../src";
import * as fz from "../src/converters/fromZigbee";
import {repInterval} from "../src/lib/constants";
import * as philips from "../src/lib/philips";
import {type AssertDefinitionArgs, assertDefinition, mockDevice, reportingItem} from "./utils";

const assertGeneratedDefinition = async (args: AssertDefinitionArgs & {externalDefinitionSource?: string}) => {
    const definition = await findByDevice(args.device, true);
    expect(definition.model).toEqual(args.device.modelID);
    if (args.externalDefinitionSource) {
        expect((await generateExternalDefinitionSource(args.device)).trim()).toEqual(args.externalDefinitionSource.trim());
    }
    // prevent unnecessary duplicate call to `findByDevice` by passing already retrieved definition
    return await assertDefinition({findByDeviceFn: () => Promise.resolve(definition), ...args});
};

describe("GenerateDefinition", () => {
    const generateBatterySource = (attributes?: {attrId: number; access?: number}[], discoveryFails = false) => {
        const device = mockDevice({modelID: "battery", endpoints: [{inputClusters: ["genPowerCfg"], outputClusters: []}]});
        const endpoint = device.getEndpoint(1);
        expect(endpoint).toBeDefined();
        vi.spyOn(endpoint, "discoverAttributes").mockImplementation(() => {
            if (discoveryFails) {
                return Promise.reject(new Error("discovery failed"));
            }

            const discoveredAttributes = Object.fromEntries(
                (attributes ?? []).map(({attrId, access}) => [
                    attrId === 0x0021 ? "batteryPercentageRemaining" : attrId === 0x0020 ? "batteryVoltage" : String(attrId),
                    {type: attrId === 0x0021 ? 0x18 : 0x20, access},
                ]),
            );
            return Promise.resolve(discoveredAttributes);
        });

        return generateExternalDefinitionSource(device);
    };

    test("empty", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "empty", endpoints: [{inputClusters: [], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [],
            toZigbee: [],
            exposes: [],
            bind: {},
            read: {},
            write: {},
            configureReporting: {},
        });
    });

    test("input(genPowerCfg) enables reporting for reportable battery attributes", async () => {
        const source = await generateBatterySource([
            {attrId: 0x0021, access: 0x04},
            {attrId: 0x0020, access: 0x04},
        ]);

        expect(source).toContain('m.battery({"percentage":true,"percentageReporting":true,"voltage":true,"voltageReporting":true})');
    });

    test("input(genPowerCfg) disables reporting for non-reportable battery attributes", async () => {
        const source = await generateBatterySource([
            {attrId: 0x0021, access: 0x00},
            {attrId: 0x0020, access: 0x00},
        ]);

        expect(source).toContain('m.battery({"percentage":true,"percentageReporting":false,"voltage":true,"voltageReporting":false})');
    });

    test("input(genPowerCfg) supports voltage without percentage", async () => {
        const source = await generateBatterySource([{attrId: 0x0020, access: 0x04}]);

        expect(source).toContain('m.battery({"percentage":false,"percentageReporting":false,"voltage":true,"voltageReporting":true})');
    });

    test("input(genPowerCfg) keeps percentage reporting enabled when access metadata is unknown", async () => {
        const source = await generateBatterySource([{attrId: 0x0021}]);

        expect(source).toContain('m.battery({"percentage":true,"percentageReporting":true,"voltage":false,"voltageReporting":false})');
    });

    test("input(genPowerCfg) without battery attributes generates no battery extend", async () => {
        const source = await generateBatterySource([{attrId: 0x0022}]);

        expect(source).toContain("extend: [],");
        expect(source).not.toContain("m.battery(");
    });

    test("input(genPowerCfg) keeps battery defaults when attribute discovery fails", async () => {
        const source = await generateBatterySource(undefined, true);

        expect(source).toContain("m.battery()");
    });

    test("input(msTemperatureMeasurement),output(genIdentify)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "temp", endpoints: [{inputClusters: ["msTemperatureMeasurement"], outputClusters: ["genIdentify"]}]}),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "msTemperatureMeasurement"})],
            toZigbee: ["temperature"],
            exposes: ["temperature"],
            bind: {1: ["msTemperatureMeasurement"]},
            read: {1: [["msTemperatureMeasurement", ["measuredValue"]]]},
            write: {},
            configureReporting: {
                1: [["msTemperatureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]]],
            },
        });
    });

    test("input(msPressureMeasurement)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "pressure", endpoints: [{inputClusters: ["msPressureMeasurement"], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "msPressureMeasurement"})],
            toZigbee: ["pressure"],
            exposes: ["pressure"],
            bind: {1: ["msPressureMeasurement"]},
            read: {1: [["msPressureMeasurement", ["measuredValue"]]]},
            write: {},
            configureReporting: {
                1: [["msPressureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 5)]]],
            },
        });
    });

    test("input(msRelativeHumidity)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "humidity", endpoints: [{inputClusters: ["msRelativeHumidity"], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "msRelativeHumidity"})],
            toZigbee: ["humidity"],
            exposes: ["humidity"],
            bind: {1: ["msRelativeHumidity"]},
            read: {1: [["msRelativeHumidity", ["measuredValue"]]]},
            write: {},
            configureReporting: {
                1: [["msRelativeHumidity", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]]],
            },
        });
    });

    test("input(msTemperatureMeasurement, genOnOff)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                manufacturerName: "vendor",
                endpoints: [{inputClusters: ["msTemperatureMeasurement", "genOnOff"], outputClusters: []}],
            }),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "msTemperatureMeasurement"}), fz.on_off, fz.power_on_behavior],
            toZigbee: ["temperature", "state", "on_time", "off_wait_time", "power_on_behavior"],
            exposes: ["power_on_behavior", "switch(state)", "temperature"],
            bind: {1: ["msTemperatureMeasurement", "genOnOff"]},
            read: {
                1: [
                    ["msTemperatureMeasurement", ["measuredValue"]],
                    ["genOnOff", ["onOff"]],
                    ["genOnOff", ["startUpOnOff"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["msTemperatureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]],
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                ],
            },
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: 'vendor',
    description: 'Automatically generated definition',
    extend: [m.temperature(), m.onOff()],
};
            `,
        });
    });

    test("input(msTemperatureMeasurement_2, genOnOff_2)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                manufacturerName: "vendor",
                endpoints: [{ID: 2, inputClusters: ["msTemperatureMeasurement", "genOnOff"], outputClusters: []}],
            }),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "msTemperatureMeasurement"}), fz.on_off, fz.power_on_behavior],
            toZigbee: ["temperature", "state", "on_time", "off_wait_time", "power_on_behavior"],
            exposes: ["power_on_behavior", "switch(state)", "temperature"],
            bind: {2: ["msTemperatureMeasurement", "genOnOff"]},
            read: {
                2: [
                    ["msTemperatureMeasurement", ["measuredValue"]],
                    ["genOnOff", ["onOff"]],
                    ["genOnOff", ["startUpOnOff"]],
                ],
            },
            write: {},
            configureReporting: {
                2: [
                    ["msTemperatureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]],
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                ],
            },
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: 'vendor',
    description: 'Automatically generated definition',
    extend: [m.temperature(), m.onOff()],
};
            `,
        });
    });

    test("input(msTemperatureMeasurement, genOnOff, msTemperatureMeasurement)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                endpoints: [
                    {inputClusters: ["msTemperatureMeasurement", "genOnOff"], outputClusters: []},
                    {ID: 2, inputClusters: ["msTemperatureMeasurement"], outputClusters: []},
                ],
            }),
            meta: {multiEndpoint: true, multiEndpointSkip: ["state", "on", "off", "power_on_behavior"]},
            endpoints: {"1": 1, "2": 2},
            fromZigbee: [expect.objectContaining({cluster: "msTemperatureMeasurement"}), fz.on_off, fz.power_on_behavior],
            toZigbee: ["temperature", "state", "on_time", "off_wait_time", "power_on_behavior"],
            exposes: ["power_on_behavior", "switch(state)", "temperature_1", "temperature_2"],
            bind: {1: ["msTemperatureMeasurement", "genOnOff"], 2: ["msTemperatureMeasurement"]},
            read: {
                1: [
                    ["msTemperatureMeasurement", ["measuredValue"]],
                    ["genOnOff", ["onOff"]],
                    ["genOnOff", ["startUpOnOff"]],
                ],
                2: [["msTemperatureMeasurement", ["measuredValue"]]],
            },
            write: {},
            configureReporting: {
                1: [
                    ["msTemperatureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]],
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                ],
                2: [["msTemperatureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]]],
            },
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [m.deviceEndpoints({"endpoints":{"1":1,"2":2},"multiEndpointSkip":["state","on","off","power_on_behavior"]}), m.temperature({"endpointNames":["1","2"]}), m.onOff()],
};
            `,
        });
    });

    test("binary light", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "onoff_light",
                endpoints: [{profileID: HA_PROFILE_ID, deviceID: ENDPOINT_DEVICE_TYPE.HAOnOffLight, inputClusters: ["genOnOff"], outputClusters: []}],
            }),
            meta: {},
            fromZigbee: [fz.on_off, fz.power_on_behavior],
            toZigbee: ["state", "on_time", "off_wait_time", "transition", "effect", "alert", "flash", "power_on_behavior"],
            exposes: ["effect", "light(state)", "power_on_behavior"],
            bind: {},
            read: {
                1: [],
            },
            write: {},
            configureReporting: {},
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['onoff_light'],
    model: 'onoff_light',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [m.light({"brightness":false})],
};
            `,
        });
    });

    test("input(genOnOff, lightingColorCtrl)", async () => {
        const attributes = {
            lightingColorCtrl: {
                attributes: {
                    colorCapabilities: 254,
                    colorTempPhysicalMin: 100,
                    colorTempPhysicalMax: 500,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"], outputClusters: [], attributes}],
            }),
            meta: {supportsEnhancedHue: true},
            fromZigbee: [fz.on_off, fz.brightness, fz.level_config, fz.color_colortemp, fz.power_on_behavior],
            toZigbee: [
                "state",
                "brightness",
                "brightness_percent",
                "on_time",
                "off_wait_time",
                "transition",
                "level_config",
                "rate",
                "brightness_move",
                "brightness_move_onoff",
                "brightness_step",
                "brightness_step_onoff",
                "color",
                "color_temp",
                "color_temp_percent",
                "color_mode",
                "color_options",
                "colortemp_move",
                "color_temp_move",
                "color_temp_step",
                "color_temp_startup",
                "hue_move",
                "saturation_move",
                "hue_step",
                "saturation_step",
                "effect",
                "alert",
                "flash",
                "power_on_behavior",
            ],
            exposes: ["effect", "light(state,brightness,color_temp,color_temp_startup,color_xy,level_config)", "power_on_behavior"],
            bind: {},
            read: {
                1: [
                    ["lightingColorCtrl", ["colorCapabilities"]],
                    ["lightingColorCtrl", ["colorTempPhysicalMin", "colorTempPhysicalMax"]],
                    ["lightingColorCtrl", ["colorMode"]],
                ],
            },
            write: {},
            configureReporting: {},
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [m.light({"colorTemp":{"range":[100,500]},"color":{"enhancedHue":true}})],
};
            `,
        });
    });

    test("light with color and color temperature", async () => {
        const attributes = {
            lightingColorCtrl: {
                attributes: {
                    colorCapabilities: 254,
                    colorTempPhysicalMin: 100,
                    colorTempPhysicalMax: 500,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"], outputClusters: [], attributes}],
            }),
            meta: {supportsEnhancedHue: true},
            fromZigbee: [fz.on_off, fz.brightness, fz.level_config, fz.color_colortemp, fz.power_on_behavior],
            toZigbee: [
                "state",
                "brightness",
                "brightness_percent",
                "on_time",
                "off_wait_time",
                "transition",
                "level_config",
                "rate",
                "brightness_move",
                "brightness_move_onoff",
                "brightness_step",
                "brightness_step_onoff",
                "color",
                "color_temp",
                "color_temp_percent",
                "color_mode",
                "color_options",
                "colortemp_move",
                "color_temp_move",
                "color_temp_step",
                "color_temp_startup",
                "hue_move",
                "saturation_move",
                "hue_step",
                "saturation_step",
                "effect",
                "alert",
                "flash",
                "power_on_behavior",
            ],
            exposes: ["effect", "light(state,brightness,color_temp,color_temp_startup,color_xy,level_config)", "power_on_behavior"],
            bind: {},
            read: {
                1: [
                    ["lightingColorCtrl", ["colorCapabilities"]],
                    ["lightingColorCtrl", ["colorTempPhysicalMin", "colorTempPhysicalMax"]],
                    ["lightingColorCtrl", ["colorMode"]],
                ],
            },
            write: {},
            configureReporting: {},
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [m.light({"colorTemp":{"range":[100,500]},"color":{"enhancedHue":true}})],
};
            `,
        });
    });

    test("Philips light with color and color temperature", async () => {
        const attributes = {
            lightingColorCtrl: {
                attributes: {
                    colorCapabilities: 254,
                    colorTempPhysicalMin: 100,
                    colorTempPhysicalMax: 500,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                manufacturerID: Zcl.ManufacturerCode.SIGNIFY_NETHERLANDS_B_V,
                endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"], outputClusters: [], attributes}],
            }),
            meta: {supportsEnhancedHue: true, supportsHueAndSaturation: true, turnsOffAtBrightness1: true},
            fromZigbee: [fz.on_off, fz.brightness, fz.level_config, fz.color_colortemp, fz.power_on_behavior, philips.manuSpecificPhilips2Fz],
            toZigbee: [
                "state",
                "brightness",
                "brightness_percent",
                "color",
                "color_temp",
                "color_temp_percent",
                "transition",
                "effect_speed",
                "gradient_scale",
                "gradient_offset",
                "gradient_style",
                "effect_color",
                "hue_power_on_behavior",
                "hue_power_on_brightness",
                "hue_power_on_color_temperature",
                "hue_power_on_color",
                "on_time",
                "off_wait_time",
                "level_config",
                "rate",
                "brightness_move",
                "brightness_move_onoff",
                "brightness_step",
                "brightness_step_onoff",
                "color_mode",
                "color_options",
                "colortemp_move",
                "color_temp_move",
                "color_temp_step",
                "color_temp_startup",
                "hue_move",
                "saturation_move",
                "hue_step",
                "saturation_step",
                "power_on_behavior",
                "effect",
            ],
            exposes: [
                "effect",
                "effect_color",
                "effect_speed",
                "light(state,brightness,color_temp,color_temp_startup,color_xy,color_hs,level_config)",
                "power_on_behavior",
            ],
            bind: {},
            read: {
                1: [
                    ["lightingColorCtrl", ["colorCapabilities"]],
                    ["lightingColorCtrl", ["colorTempPhysicalMin", "colorTempPhysicalMax"]],
                    ["lightingColorCtrl", ["colorMode"]],
                ],
            },
            write: {},
            configureReporting: [],
            externalDefinitionSource: `
import * as philips from 'zigbee-herdsman-converters/lib/philips';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [philips.m.light({"colorTemp":{"range":[100,500]},"color":{"enhancedHue":true}})],
};
            `,
        });
    });

    test("Electricity meter", async () => {
        const attributes = {
            haElectricalMeasurement: {
                attributes: {
                    acPowerDivisor: 1000,
                    acPowerMultiplier: 1,
                    acCurrentDivisor: 1000,
                    acCurrentMultiplier: 1,
                    acVoltageDivisor: 1000,
                    acVoltageMultiplier: 1,
                },
            },
            seMetering: {
                attributes: {
                    divisor: 1000,
                    multiplier: 1,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "combo",
                endpoints: [{inputClusters: ["genOnOff", "seMetering", "haElectricalMeasurement"], outputClusters: [], attributes}],
            }),
            meta: undefined,
            fromZigbee: [fz.on_off, fz.power_on_behavior, fz.electrical_measurement, fz.metering],
            toZigbee: [
                "state",
                "on_time",
                "off_wait_time",
                "power_on_behavior",
                "power",
                "voltage",
                "current",
                "energy",
                "produced_energy",
                "ac_frequency",
                "power_factor",
            ],
            exposes: ["current", "energy", "power", "power_on_behavior", "switch(state)", "voltage"],
            bind: {1: ["genOnOff", "haElectricalMeasurement", "seMetering"]},
            read: {
                1: [
                    ["genOnOff", ["onOff"]],
                    ["genOnOff", ["startUpOnOff"]],
                    ["haElectricalMeasurement", ["acPowerDivisor", "acPowerMultiplier"]],
                    ["haElectricalMeasurement", ["acCurrentDivisor", "acCurrentMultiplier"]],
                    ["haElectricalMeasurement", ["acVoltageDivisor", "acVoltageMultiplier"]],
                    ["haElectricalMeasurement", ["activePower", "rmsCurrent", "rmsVoltage"]],
                    ["seMetering", ["divisor", "multiplier"]],
                    ["seMetering", ["currentSummDelivered"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                    [
                        "haElectricalMeasurement",
                        [
                            reportingItem("activePower", 10, 65000, 5000),
                            reportingItem("rmsCurrent", 10, 65000, 50),
                            reportingItem("rmsVoltage", 10, 65000, 5000),
                        ],
                    ],
                    ["seMetering", [reportingItem("currentSummDelivered", 10, 65000, 100)]],
                ],
            },
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['combo'],
    model: 'combo',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [m.onOff(), m.electricityMeter()],
};
            `,
        });
    });

    test("Electricity DC meter", async () => {
        const attributes = {
            haElectricalMeasurement: {
                attributes: {
                    measurementType: 1 << 6,
                    dcPowerDivisor: 10000,
                    dcPowerMultiplier: 1,
                    dcCurrentDivisor: 1000,
                    dcCurrentMultiplier: 1,
                    dcVoltageDivisor: 100,
                    dcVoltageMultiplier: 1,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "dc",
                endpoints: [{ID: 2, inputClusters: ["haElectricalMeasurement"], attributes}],
            }),
            meta: undefined,
            fromZigbee: [fz.electrical_measurement],
            toZigbee: ["voltage", "current", "power"],
            exposes: ["current_2", "power_2", "voltage_2"],
            bind: {2: ["haElectricalMeasurement"]},
            read: {
                2: [
                    ["haElectricalMeasurement", ["dcPowerDivisor", "dcPowerMultiplier"]],
                    ["haElectricalMeasurement", ["dcVoltageDivisor", "dcVoltageMultiplier"]],
                    ["haElectricalMeasurement", ["dcCurrentDivisor", "dcCurrentMultiplier"]],
                    ["haElectricalMeasurement", ["dcPower", "dcVoltage", "dcCurrent"]],
                ],
            },
            write: {},
            configureReporting: {
                2: [
                    [
                        "haElectricalMeasurement",
                        [
                            reportingItem("dcPower", 10, 65000, 1000),
                            reportingItem("dcVoltage", 10, 65000, 10),
                            reportingItem("dcCurrent", 10, 65000, 100),
                        ],
                    ],
                ],
            },
            externalDefinitionSource: `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['dc'],
    model: 'dc',
    vendor: '',
    description: 'Automatically generated definition',
    extend: [m.electricityMeter({"cluster":"electrical","electricalMeasurementType":"dc","endpointNames":["2"]})],
};
            `,
        });
    });

    test("input(genBinaryInput, genAnalogInput), output(genBinaryOutput, genAnalogOutput)", async () => {
        const attr10 = {
            genBinaryInput: {
                attributes: {
                    description: "my_binary_name",
                },
            },
            genAnalogOutput: {
                attributes: {
                    description: "my_output_name",
                    applicationType: 0,
                    engineeringUnits: 62,
                    minPresentValue: 0.0,
                    maxPresentValue: 30.0,
                    resolution: 0.1,
                    presentValue: 15.0,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "temp",
                endpoints: [
                    {
                        ID: 10,
                        inputClusters: ["genBinaryInput", "genBinaryOutput", "genAnalogInput", "genAnalogOutput"],
                        outputClusters: [],
                        attributes: attr10,
                        read: vi.fn(async () => Promise.reject(new Error("use-fallback"))),
                    },
                ],
            }),
            meta: undefined,
            fromZigbee: [
                expect.objectContaining({cluster: "genBinaryInput"}),
                expect.objectContaining({cluster: "genBinaryOutput"}),
                expect.objectContaining({cluster: "genAnalogInput"}),
                expect.objectContaining({cluster: "genAnalogOutput"}),
            ],
            toZigbee: ["binary_input", "binary_output", "analog_input", "analog_out_temperature"],
            exposes: ["analog_input", "analog_out_temperature", "binary_input", "binary_output"],
            bind: {10: ["genBinaryInput", "genBinaryOutput", "genAnalogInput", "genAnalogOutput"]},
            read: {
                10: [
                    ["genBinaryOutput", ["description"], {sendPolicy: "immediate", disableRecovery: true}],
                    ["genAnalogInput", ["description"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["applicationType"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["engineeringUnits"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["minPresentValue"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["maxPresentValue"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["resolution"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genBinaryInput", ["presentValue"]],
                    ["genBinaryOutput", ["presentValue"]],
                    ["genAnalogInput", ["presentValue"]],
                    ["genAnalogOutput", ["presentValue"]],
                ],
            },
            write: {},
            configureReporting: {
                10: [
                    ["genBinaryInput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genBinaryOutput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genAnalogInput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genAnalogOutput", [reportingItem("presentValue", 0, 65000, 1)]],
                ],
            },
        });
    });

    test("input(genBinaryInput, genAnalogInput), output(genBinaryOutput, genAnalogOutput), x2 endpoints", async () => {
        const attr10 = {
            genAnalogInput: {
                attributes: {
                    description: "my_custom_name",
                    applicationType: 0,
                    engineeringUnits: 62,
                    minPresentValue: 0.0,
                    maxPresentValue: 30.0,
                    resolution: 0.1,
                    presentValue: 15.0,
                },
            },
            genBinaryInput: {
                attributes: {
                    description: "my_binary_name",
                },
            },
            genAnalogOutput: {
                attributes: {
                    description: "my_output_name",
                    applicationType: 0,
                    engineeringUnits: 62,
                    minPresentValue: 0.0,
                    maxPresentValue: 30.0,
                    resolution: 0.1,
                    presentValue: 15.0,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "temp",
                endpoints: [
                    {
                        ID: 10,
                        inputClusters: ["genBinaryInput", "genBinaryOutput", "genAnalogInput", "genAnalogOutput"],
                        outputClusters: [],
                        attributes: attr10,
                    },
                    {
                        ID: 11,
                        inputClusters: ["genBinaryInput", "genBinaryOutput", "genAnalogInput", "genAnalogOutput"],
                        outputClusters: [],
                        read: vi.fn(async () => Promise.reject(new Error("use-fallback"))),
                    },
                ],
            }),
            meta: {multiEndpoint: true},
            fromZigbee: [
                expect.objectContaining({cluster: "genBinaryInput"}),
                expect.objectContaining({cluster: "genBinaryOutput"}),
                expect.objectContaining({cluster: "genAnalogInput"}),
                expect.objectContaining({cluster: "genAnalogOutput"}),
            ],
            toZigbee: ["binary_input", "binary_output", "analog_in_temperature", "analog_input", "analog_out_temperature", "analog_output"],
            exposes: [
                "analog_in_temperature_10",
                "analog_input_11",
                "analog_out_temperature_10",
                "analog_output_11",
                "binary_input_10",
                "binary_input_11",
                "binary_output_10",
                "binary_output_11",
            ],
            bind: {
                10: ["genBinaryInput", "genBinaryOutput", "genAnalogInput", "genAnalogOutput"],
                11: ["genBinaryInput", "genBinaryOutput", "genAnalogInput", "genAnalogOutput"],
            },
            read: {
                10: [
                    ["genBinaryOutput", ["description"], {sendPolicy: "immediate", disableRecovery: true}],
                    ["genBinaryInput", ["presentValue"]],
                    ["genBinaryOutput", ["presentValue"]],
                    ["genAnalogInput", ["presentValue"]],
                    ["genAnalogOutput", ["presentValue"]],
                ],
                11: [
                    ["genBinaryInput", ["description"], {sendPolicy: "immediate", disableRecovery: true}],
                    ["genBinaryOutput", ["description"], {sendPolicy: "immediate", disableRecovery: true}],
                    ["genAnalogInput", ["description"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["applicationType"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["engineeringUnits"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["minPresentValue"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["maxPresentValue"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogInput", ["resolution"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogOutput", ["description"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogOutput", ["applicationType"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogOutput", ["engineeringUnits"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogOutput", ["minPresentValue"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogOutput", ["maxPresentValue"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genAnalogOutput", ["resolution"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["genBinaryInput", ["presentValue"]],
                    ["genBinaryOutput", ["presentValue"]],
                    ["genAnalogInput", ["presentValue"]],
                    ["genAnalogOutput", ["presentValue"]],
                ],
            },
            write: {},
            configureReporting: {
                10: [
                    ["genBinaryInput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genBinaryOutput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genAnalogInput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genAnalogOutput", [reportingItem("presentValue", 0, 65000, 1)]],
                ],
                11: [
                    ["genBinaryInput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genBinaryOutput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genAnalogInput", [reportingItem("presentValue", 0, 65000, 1)]],
                    ["genAnalogOutput", [reportingItem("presentValue", 0, 65000, 1)]],
                ],
            },
            endpoints: {"10": 10, "11": 11},
        });
    });

    test("input(hvacFanCtrl)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "fan", endpoints: [{inputClusters: ["hvacFanCtrl"], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "hvacFanCtrl"})],
            toZigbee: ["fan_mode", "fan_state"],
            exposes: ["fan(state,mode)"],
            bind: {1: ["hvacFanCtrl", "hvacFanCtrl"]},
            read: {1: [["hvacFanCtrl", ["fanMode"]]]},
            write: {},
            configureReporting: {
                1: [["hvacFanCtrl", [reportingItem("fanMode", 0, repInterval.HOUR, 0)]]],
            },
        });
    });

    test("input(hvacUserInterfaceCfg)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "thermostat_ui", endpoints: [{inputClusters: ["hvacUserInterfaceCfg"], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "hvacUserInterfaceCfg"})],
            toZigbee: ["temperature_display_mode", "keypad_lockout"],
            exposes: ["keypad_lockout", "temperature_display_mode"],
            bind: {1: ["hvacUserInterfaceCfg", "hvacUserInterfaceCfg"]},
            read: {1: [["hvacUserInterfaceCfg", ["keypadLockout"]]]},
            write: {},
            configureReporting: {
                1: [["hvacUserInterfaceCfg", [reportingItem("keypadLockout", 10, repInterval.HOUR, 0)]]],
            },
        });
    });

    test("input(hvacThermostat) heating only", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "thermo_heat",
                endpoints: [{inputClusters: ["hvacThermostat"], outputClusters: []}],
            }),
            meta: {thermostat: {}},
            fromZigbee: [expect.objectContaining({cluster: "hvacThermostat"})],
            toZigbee: ["local_temperature", "occupied_heating_setpoint", "system_mode", "running_state"],
            exposes: ["climate(local_temperature,occupied_heating_setpoint,system_mode,running_state)"],
            bind: {1: ["hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat"]},
            read: {
                1: [
                    ["hvacThermostat", ["ctrlSeqeOfOper"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["hvacThermostat", ["localTemp"]],
                    ["hvacThermostat", ["occupiedHeatingSetpoint"]],
                    ["hvacThermostat", ["systemMode"]],
                    ["hvacThermostat", ["runningState"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["hvacThermostat", [reportingItem("localTemp", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedHeatingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("systemMode", 0, repInterval.HOUR, 0)]],
                    ["hvacThermostat", [reportingItem("runningState", 0, repInterval.HOUR, 0)]],
                ],
            },
        });
    });

    test("input(hvacThermostat, hvacFanCtrl) on same endpoint", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "thermo_fan",
                endpoints: [{inputClusters: ["hvacThermostat", "hvacFanCtrl"], outputClusters: []}],
            }),
            meta: {thermostat: {}},
            fromZigbee: [expect.objectContaining({cluster: "hvacThermostat"})],
            toZigbee: ["local_temperature", "occupied_heating_setpoint", "system_mode", "running_state", "fan_mode", "fan_state"],
            exposes: ["climate(local_temperature,occupied_heating_setpoint,system_mode,running_state,fan_mode)"],
            bind: {1: ["hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacFanCtrl", "hvacFanCtrl"]},
            read: {
                1: [
                    ["hvacThermostat", ["ctrlSeqeOfOper"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["hvacThermostat", ["localTemp"]],
                    ["hvacThermostat", ["occupiedHeatingSetpoint"]],
                    ["hvacThermostat", ["systemMode"]],
                    ["hvacThermostat", ["runningState"]],
                    ["hvacFanCtrl", ["fanMode"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["hvacThermostat", [reportingItem("localTemp", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedHeatingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("systemMode", 0, repInterval.HOUR, 0)]],
                    ["hvacThermostat", [reportingItem("runningState", 0, repInterval.HOUR, 0)]],
                    ["hvacFanCtrl", [reportingItem("fanMode", 0, repInterval.HOUR, 0)]],
                ],
            },
        });
    });

    test("input(hvacThermostat) cooling only", async () => {
        const attributes = {
            hvacThermostat: {
                attributes: {
                    ctrlSeqeOfOper: 0,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "thermo_cool",
                endpoints: [{inputClusters: ["hvacThermostat"], outputClusters: [], attributes}],
            }),
            meta: {thermostat: {}},
            fromZigbee: [expect.objectContaining({cluster: "hvacThermostat"})],
            toZigbee: ["local_temperature", "occupied_cooling_setpoint", "system_mode", "running_state"],
            exposes: ["climate(local_temperature,occupied_cooling_setpoint,system_mode,running_state)"],
            bind: {1: ["hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat"]},
            read: {
                1: [
                    ["hvacThermostat", ["localTemp"]],
                    ["hvacThermostat", ["occupiedCoolingSetpoint"]],
                    ["hvacThermostat", ["systemMode"]],
                    ["hvacThermostat", ["runningState"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["hvacThermostat", [reportingItem("localTemp", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedCoolingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("systemMode", 0, repInterval.HOUR, 0)]],
                    ["hvacThermostat", [reportingItem("runningState", 0, repInterval.HOUR, 0)]],
                ],
            },
        });
    });

    test("input(hvacThermostat) heating only (ctrlSeqeOfOper=2)", async () => {
        const attributes = {
            hvacThermostat: {
                attributes: {
                    ctrlSeqeOfOper: 2,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "thermo_heat2",
                endpoints: [{inputClusters: ["hvacThermostat"], outputClusters: [], attributes}],
            }),
            meta: {thermostat: {}},
            fromZigbee: [expect.objectContaining({cluster: "hvacThermostat"})],
            toZigbee: ["local_temperature", "occupied_heating_setpoint", "system_mode", "running_state"],
            exposes: ["climate(local_temperature,occupied_heating_setpoint,system_mode,running_state)"],
            bind: {1: ["hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat"]},
            read: {
                1: [
                    ["hvacThermostat", ["localTemp"]],
                    ["hvacThermostat", ["occupiedHeatingSetpoint"]],
                    ["hvacThermostat", ["systemMode"]],
                    ["hvacThermostat", ["runningState"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["hvacThermostat", [reportingItem("localTemp", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedHeatingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("systemMode", 0, repInterval.HOUR, 0)]],
                    ["hvacThermostat", [reportingItem("runningState", 0, repInterval.HOUR, 0)]],
                ],
            },
        });
    });

    test("input(hvacThermostat) heating and cooling", async () => {
        const attributes = {
            hvacThermostat: {
                attributes: {
                    ctrlSeqeOfOper: 4,
                },
            },
        };

        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "thermo_both",
                endpoints: [{inputClusters: ["hvacThermostat"], outputClusters: [], attributes}],
            }),
            meta: {thermostat: {}},
            fromZigbee: [expect.objectContaining({cluster: "hvacThermostat"})],
            toZigbee: ["local_temperature", "occupied_heating_setpoint", "occupied_cooling_setpoint", "system_mode", "running_state"],
            exposes: ["climate(local_temperature,occupied_heating_setpoint,occupied_cooling_setpoint,system_mode,running_state)"],
            bind: {1: ["hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat", "hvacThermostat"]},
            read: {
                1: [
                    ["hvacThermostat", ["localTemp"]],
                    ["hvacThermostat", ["occupiedHeatingSetpoint"]],
                    ["hvacThermostat", ["occupiedCoolingSetpoint"]],
                    ["hvacThermostat", ["systemMode"]],
                    ["hvacThermostat", ["runningState"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["hvacThermostat", [reportingItem("localTemp", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedHeatingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedCoolingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("systemMode", 0, repInterval.HOUR, 0)]],
                    ["hvacThermostat", [reportingItem("runningState", 0, repInterval.HOUR, 0)]],
                ],
            },
        });
    });

    test("input(hvacThermostat) ctrlSeqeOfOper persisted in device meta", async () => {
        const device = mockDevice({
            modelID: "thermo_meta",
            endpoints: [{inputClusters: ["hvacThermostat"], outputClusters: [], read: vi.fn(async () => ({ctrlSeqeOfOper: 2}))}],
        });

        await findByDevice(device, true);
        expect(device.endpoints[0].read).toHaveBeenCalled();
        expect(device.meta.ctrlSeqeOfOper).toEqual({1: 2});

        // Second generation must reuse the persisted value without reading from the device again.
        vi.mocked(device.endpoints[0].read).mockClear();
        await findByDevice(device, true);
        expect(device.endpoints[0].read).not.toHaveBeenCalled();
    });

    test("input(hvacThermostat, hvacFanCtrl, hvacUserInterfaceCfg) full HVAC", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({
                modelID: "full_hvac",
                endpoints: [{inputClusters: ["hvacThermostat", "hvacFanCtrl", "hvacUserInterfaceCfg"], outputClusters: []}],
            }),
            meta: {thermostat: {}},
            fromZigbee: [expect.objectContaining({cluster: "hvacThermostat"}), expect.objectContaining({cluster: "hvacUserInterfaceCfg"})],
            toZigbee: [
                "local_temperature",
                "occupied_heating_setpoint",
                "system_mode",
                "running_state",
                "fan_mode",
                "fan_state",
                "temperature_display_mode",
                "keypad_lockout",
            ],
            exposes: [
                "climate(local_temperature,occupied_heating_setpoint,system_mode,running_state,fan_mode)",
                "keypad_lockout",
                "temperature_display_mode",
            ],
            bind: {
                1: [
                    "hvacThermostat",
                    "hvacThermostat",
                    "hvacThermostat",
                    "hvacThermostat",
                    "hvacThermostat",
                    "hvacFanCtrl",
                    "hvacFanCtrl",
                    "hvacUserInterfaceCfg",
                    "hvacUserInterfaceCfg",
                ],
            },
            read: {
                1: [
                    ["hvacThermostat", ["ctrlSeqeOfOper"], {disableRecovery: true, sendPolicy: "immediate"}],
                    ["hvacThermostat", ["localTemp"]],
                    ["hvacThermostat", ["occupiedHeatingSetpoint"]],
                    ["hvacThermostat", ["systemMode"]],
                    ["hvacThermostat", ["runningState"]],
                    ["hvacFanCtrl", ["fanMode"]],
                    ["hvacUserInterfaceCfg", ["keypadLockout"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["hvacThermostat", [reportingItem("localTemp", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("occupiedHeatingSetpoint", 0, repInterval.HOUR, 10)]],
                    ["hvacThermostat", [reportingItem("systemMode", 0, repInterval.HOUR, 0)]],
                    ["hvacThermostat", [reportingItem("runningState", 0, repInterval.HOUR, 0)]],
                    ["hvacFanCtrl", [reportingItem("fanMode", 0, repInterval.HOUR, 0)]],
                    ["hvacUserInterfaceCfg", [reportingItem("keypadLockout", 10, repInterval.HOUR, 0)]],
                ],
            },
        });
    });

    test("input(genIdentify)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "identify_device", endpoints: [{inputClusters: ["genIdentify"], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [],
            toZigbee: ["identify"],
            exposes: ["identify"],
            bind: {},
            read: {},
            write: {},
            configureReporting: {},
        });
    });

    test("input(lightingBallastCfg)", async () => {
        await assertGeneratedDefinition({
            device: mockDevice({modelID: "ballast_device", endpoints: [{inputClusters: ["lightingBallastCfg"], outputClusters: []}]}),
            meta: undefined,
            fromZigbee: [expect.objectContaining({cluster: "lightingBallastCfg"})],
            toZigbee: ["ballast_config", "ballast_minimum_level", "ballast_maximum_level", "ballast_power_on_level"],
            exposes: ["ballast_maximum_level", "ballast_minimum_level"],
            bind: {},
            read: {1: [["lightingBallastCfg", ["minLevel", "maxLevel"]]]},
            write: {},
            configureReporting: {},
        });
    });

    test("input(msTemperatureMeasurement), output(genOta)", async () => {
        const device = mockDevice({
            modelID: "ota_device",
            manufacturerName: "vendor",
            endpoints: [{inputClusters: ["msTemperatureMeasurement"], outputClusters: ["genOta"]}],
        });
        expect((await findByDevice(device, true)).ota).toBe(true);
        expect((await generateExternalDefinitionSource(device)).trim()).toEqual(
            `
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';

export default {
    zigbeeModel: ['ota_device'],
    model: 'ota_device',
    vendor: 'vendor',
    description: 'Automatically generated definition',
    extend: [m.temperature()],
    ota: true,
};
`.trim(),
        );
    });

    test("input(genOnOff), output(genOta_2)", async () => {
        const device = mockDevice({modelID: "ota_device_2", endpoints: [{inputClusters: ["genOnOff"]}, {ID: 2, outputClusters: ["genOta"]}]});
        expect((await findByDevice(device, true)).ota).toBe(true);
    });

    test("input(genOta) does not enable OTA", async () => {
        const device = mockDevice({modelID: "ota_server", endpoints: [{inputClusters: ["genOta"], outputClusters: []}]});
        expect((await findByDevice(device, true)).ota).toBeUndefined();
        expect(await generateExternalDefinitionSource(device)).not.toContain("ota:");
    });
});
