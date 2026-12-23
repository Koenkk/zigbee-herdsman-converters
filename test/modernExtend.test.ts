import {describe, expect, test, vi} from "vitest";
import * as fz from "../src/converters/fromZigbee";
import * as tz from "../src/converters/toZigbee";
import {findByDevice} from "../src/index";
import {repInterval} from "../src/lib/constants";
import type {Numeric} from "../src/lib/exposes";
import {fromZigbee as lumiFz} from "../src/lib/lumi";
import {binary, co2, electricityMeter, light, numeric, setupAttributes} from "../src/lib/modernExtend";
import * as philips from "../src/lib/philips";
import {assertDefinition, mockDevice, reportingItem} from "./utils";

describe("ModernExtend", () => {
    test("numeric preserves explicit per-endpoint optional values", () => {
        const extend = numeric({
            name: "measurement",
            cluster: "genBasic",
            attribute: "zclVersion",
            description: "Measurement",
            endpointNames: ["first", "second"],
            valueMin: [10, undefined],
        });

        expect(extend.exposes?.map((expose) => (expose as Numeric).value_min)).toStrictEqual([10, undefined]);
    });

    test("numeric broadcasts single optional values to each endpoint", () => {
        const extend = numeric({
            name: "measurement",
            cluster: "genBasic",
            attribute: "zclVersion",
            description: "Measurement",
            endpointNames: ["first", "second"],
            valueMin: [10],
        });

        expect(extend.exposes?.map((expose) => (expose as Numeric).value_min)).toStrictEqual([10, 10]);
    });

    test("numeric rounds scaled values before writing them", async () => {
        const extend = numeric({
            name: "occupied_heating_setpoint",
            cluster: "hvacThermostat",
            attribute: "occupiedHeatingSetpoint",
            description: "Heating setpoint",
            scale: 100,
        });
        const device = mockDevice({modelID: "test", endpoints: [{ID: 1, inputClusters: ["hvacThermostat"]}]});
        const endpoint = device.getEndpoint(1);

        await extend.toZigbee[0].convertSet(endpoint, "occupied_heating_setpoint", 19.9, {device} as never);

        expect(endpoint.write).toHaveBeenCalledWith("hvacThermostat", {occupiedHeatingSetpoint: 1990}, undefined);
    });

    test("co2 reports whole ppm for a single precision measuredValue", () => {
        const converter = co2().fromZigbee[0];
        for (const ppm of [301, 415, 1000, 2500]) {
            const payload = converter.convert({} as never, {data: {measuredValue: Math.fround(ppm / 1000000)}} as never, () => {}, {}, {} as never);
            expect(payload).toStrictEqual({co2: ppm});
        }
    });

    test("binary preserves explicit per-endpoint optional values", () => {
        const extend = binary({
            name: "state",
            cluster: "genBasic",
            attribute: "zclVersion",
            valueOn: [true, 1],
            valueOff: [false, 0],
            description: ["First endpoint", "Second endpoint"],
            endpointName: ["first", "second"],
            label: ["First", undefined],
            homeassistant: [{name: "First"}, undefined],
        });

        expect(extend.exposes?.map((expose) => expose.description)).toStrictEqual(["First endpoint", "Second endpoint"]);
        expect(extend.exposes?.map((expose) => expose.label)).toStrictEqual(["First", "State"]);
        expect(extend.exposes?.map((expose) => expose.homeassistant)).toStrictEqual([{name: "First"}, undefined]);
    });

    test("light({turnsOffAtBrightness1: true})", async () => {
        await assertDefinition({
            device: mockDevice({modelID: "FWG125Bulb50AU", endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl"]}]}),
            meta: {turnsOffAtBrightness1: true},
            fromZigbee: [fz.on_off, fz.brightness, fz.level_config, fz.power_on_behavior],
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
                "effect",
                "alert",
                "flash",
                "power_on_behavior",
            ],
            exposes: ["effect", "light(state,brightness)", "power_on_behavior"],
            bind: {},
            read: {},
            write: {},
            configureReporting: {},
        });
    });

    test("light levelConfig includes its toZigbee converter once", () => {
        const extend = light({levelConfig: {features: ["on_level"]}});
        expect(extend.toZigbee?.filter((converter) => converter === tz.level_config)).toHaveLength(1);
    });

    test("light({colorTemp: {range: undefined}})", async () => {
        await assertDefinition({
            device: mockDevice({modelID: "TWGU10Bulb50AU", endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}]}),
            meta: {},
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
                "color_temp",
                "color_temp_percent",
                "color_mode",
                "color_options",
                "colortemp_move",
                "color_temp_move",
                "color_temp_step",
                "color_temp_startup",
                "effect",
                "alert",
                "flash",
                "power_on_behavior",
            ],
            exposes: ["effect", "light(state,brightness,color_temp,color_temp_startup,level_config)", "power_on_behavior"],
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
        });
    });

    test('light({color: {modes: ["xy", "hs"], applyRedFix: true}, colorTemp: {range: [153, 555], startup: false}, turnsOffAtBrightness1: true, powerOnBehavior: false}', async () => {
        await assertDefinition({
            device: mockDevice({modelID: "OPL 130 C", endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}]}),
            meta: {applyRedFix: true, supportsHueAndSaturation: true, turnsOffAtBrightness1: true},
            fromZigbee: [fz.on_off, fz.brightness, fz.level_config, fz.color_colortemp],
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
                "hue_move",
                "saturation_move",
                "hue_step",
                "saturation_step",
                "effect",
                "alert",
                "flash",
            ],
            exposes: ["effect", "light(state,brightness,color_temp,color_xy,color_hs,level_config)"],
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
        });
    });

    test("light({color: true})", async () => {
        await assertDefinition({
            device: mockDevice({modelID: "ZHA-ColorLight", endpoints: [{inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}]}),
            meta: {},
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
        });
    });

    test("onOff({powerOnBehavior: false}), electricalMeasurements({current: {divisor: 1000}, voltage: {divisor: 1}, power: {divisor: 1}, energy: {divisor: 100}})", async () => {
        await assertDefinition({
            device: mockDevice({modelID: "SP 120", endpoints: [{inputClusters: ["genOnOff", "haElectricalMeasurement", "seMetering"]}]}),
            meta: undefined,
            fromZigbee: [fz.on_off, fz.electrical_measurement, fz.metering],
            toZigbee: [
                "state",
                "on_time",
                "off_wait_time",
                "power",
                "voltage",
                "current",
                "energy",
                "produced_energy",
                "ac_frequency",
                "power_factor",
            ],
            exposes: ["current", "energy", "power", "switch(state)", "voltage"],
            bind: {1: ["genOnOff", "haElectricalMeasurement", "seMetering"]},
            read: {
                1: [
                    ["genOnOff", ["onOff"]],
                    ["haElectricalMeasurement", ["activePower", "rmsCurrent", "rmsVoltage"]],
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
                            reportingItem("activePower", 10, 65000, 5),
                            reportingItem("rmsCurrent", 10, 65000, 50),
                            reportingItem("rmsVoltage", 10, 65000, 5),
                        ],
                    ],
                    ["seMetering", [reportingItem("currentSummDelivered", 10, 65000, 10)]],
                ],
            },
        });
    });

    test("electricityMeter marks secondary electrical telemetry diagnostic for Home Assistant", () => {
        const exposes = electricityMeter({acFrequency: true, threePhase: true}).exposes ?? [];
        const byProperty = (property: string) => exposes.find((expose) => "property" in expose && expose.property === property);

        expect(byProperty("power")?.homeassistant).toBeUndefined();
        expect(byProperty("voltage")).toMatchObject({homeassistant: {entityCategory: "diagnostic"}});
        expect(byProperty("ac_frequency")).toMatchObject({homeassistant: {entityCategory: "diagnostic"}});
        expect(byProperty("voltage_phase_b")).toMatchObject({homeassistant: {entityCategory: "diagnostic"}});
        expect(byProperty("voltage_phase_c")).toMatchObject({homeassistant: {entityCategory: "diagnostic"}});
    });

    test(`philips.m.light({colorTemp: {range: [153, 500]}, color: true, gradient: {extraEffects: ["sparkle", "opal", "glisten"]}})`, async () => {
        await assertDefinition({
            device: mockDevice({
                modelID: "LCX012",
                endpoints: [{ID: 1, inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"], inputClusterIDs: [0xfc03]}, {ID: 242}],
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
                "gradient_scene",
                "gradient",
                "gradient_style",
                "identify",
            ],
            exposes: [
                "effect",
                "effect_color",
                "effect_speed",
                "gradient",
                "gradient_offset",
                "gradient_scale",
                "gradient_scene",
                "gradient_style",
                "identify",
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
            configureReporting: {},
        });
    });

    test("philips.m.light() for a white-only bulb leaves color keys to a group's color bulbs", () => {
        const white = philips.m.light().toZigbee ?? [];
        const color = philips.m.light({colorTemp: {range: [153, 500]}, color: true}).toZigbee ?? [];
        const whiteKeys = white.flatMap((c) => c.key);
        expect(whiteKeys).toEqual(expect.arrayContaining(["state", "brightness", "brightness_percent", "transition"]));
        for (const key of ["color", "color_temp", "color_temp_percent"]) {
            expect(whiteKeys).not.toContain(key);
            // Zigbee2MQTT picks a group's converter for a key from its members' converters in
            // member order, so with the white bulb first the color bulb's must be the one found.
            const found = [...white, ...color].find((c) => c.key.includes(key));
            expect(color).toContain(found);
        }
    });

    test(`ledvanceLight({configureReporting: true, endpoints: {'l1': 10, 'l2': 11, 's1': 25}, ota: true})`, async () => {
        await assertDefinition({
            device: mockDevice({
                modelID: "Zigbee 3.0 DALI CONV LI",
                endpoints: [
                    {ID: 10, inputClusters: ["genOnOff", "genLevelCtrl"]},
                    {ID: 11, inputClusters: ["genOnOff", "genLevelCtrl"]},
                    {ID: 25, inputClusters: ["genOnOff", "genLevelCtrl"]},
                    {ID: 242, inputClusters: []},
                ],
            }),
            meta: {multiEndpoint: true},
            fromZigbee: [fz.command_toggle, fz.command_move, fz.command_stop, fz.on_off, fz.brightness, fz.level_config],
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
                "effect",
                "alert",
                "flash",
                "set_transition",
                "remember_state",
                "osram_set_transition",
                "osram_remember_state",
            ],
            exposes: [
                "action",
                "effect_l1",
                "effect_l2",
                "effect_s1",
                "light_l1(state,brightness)",
                "light_l2(state,brightness)",
                "light_s1(state,brightness)",
            ],
            bind: {
                10: ["genOnOff", "genLevelCtrl"],
                11: ["genOnOff", "genLevelCtrl"],
                25: ["genOnOff", "genLevelCtrl"],
            },
            read: {
                10: [
                    ["genOnOff", ["onOff"]],
                    ["genLevelCtrl", ["currentLevel"]],
                ],
                11: [
                    ["genOnOff", ["onOff"]],
                    ["genLevelCtrl", ["currentLevel"]],
                ],
                25: [
                    ["genOnOff", ["onOff"]],
                    ["genLevelCtrl", ["currentLevel"]],
                ],
            },
            write: {},
            configureReporting: {
                10: [
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                    ["genLevelCtrl", [reportingItem("currentLevel", 5, 65000, 1)]],
                ],
                11: [
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                    ["genLevelCtrl", [reportingItem("currentLevel", 5, 65000, 1)]],
                ],
                25: [
                    ["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]],
                    ["genLevelCtrl", [reportingItem("currentLevel", 5, 65000, 1)]],
                ],
            },
            endpoints: {l1: 10, l2: 11, s1: 25},
        });
    });

    test("onOff({endpoints: {top: 1, bottom: 2}})", async () => {
        await assertDefinition({
            device: mockDevice({
                modelID: "PM-S240R-ZB",
                endpoints: [
                    {ID: 1, inputClusters: ["genOnOff"]},
                    {ID: 2, inputClusters: ["genOnOff"]},
                ],
            }),
            meta: {multiEndpoint: true},
            fromZigbee: [fz.on_off],
            toZigbee: ["state", "on_time", "off_wait_time"],
            exposes: ["switch_bottom(state)", "switch_top(state)"],
            bind: {
                1: ["genOnOff"],
                2: ["genOnOff"],
            },
            read: {
                1: [["genOnOff", ["onOff"]]],
                2: [["genOnOff", ["onOff"]]],
            },
            write: {},
            configureReporting: {
                1: [["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]]],
                2: [["genOnOff", [reportingItem("onOff", 0, repInterval.MAX, 1)]]],
            },
            endpoints: {bottom: 2, top: 1},
        });
    });

    test("VOCKQJK11LM", async () => {
        await assertDefinition({
            device: mockDevice({modelID: "lumi.airmonitor.acn01", endpoints: [{ID: 1, inputClusters: []}]}),
            meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
            fromZigbee: [
                fz.battery,
                lumiFz.lumi_specific,
                expect.objectContaining({cluster: "manuSpecificLumi"}),
                expect.objectContaining({cluster: "genAnalogInput"}),
                expect.objectContaining({cluster: "msTemperatureMeasurement"}),
                expect.objectContaining({cluster: "msRelativeHumidity"}),
                expect.objectContaining({cluster: "manuSpecificLumi"}),
                expect.objectContaining({cluster: "manuSpecificLumi"}),
            ],
            toZigbee: ["air_quality", "voc", "temperature", "humidity", "display_unit"],
            exposes: [
                "air_quality",
                "battery",
                "device_temperature",
                "display_unit",
                "humidity",
                "power_outage_count",
                "temperature",
                "voc",
                "voltage",
            ],
            bind: {
                1: ["genPowerCfg", "genAnalogInput", "msTemperatureMeasurement", "msRelativeHumidity"],
            },
            read: {
                1: [
                    ["genPowerCfg", ["batteryVoltage"]],
                    ["manuSpecificLumi", ["airQuality"]],
                    ["genAnalogInput", ["presentValue"]],
                    ["msTemperatureMeasurement", ["measuredValue"]],
                    ["msRelativeHumidity", ["measuredValue"]],
                    ["manuSpecificLumi", ["displayUnit"]],
                ],
            },
            write: {},
            configureReporting: {
                1: [
                    ["genPowerCfg", [reportingItem("batteryVoltage", repInterval.HOUR, repInterval.MAX, 0)]],
                    ["genAnalogInput", [reportingItem("presentValue", 10, repInterval.HOUR, 5)]],
                    ["msTemperatureMeasurement", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]],
                    ["msRelativeHumidity", [reportingItem("measuredValue", 10, repInterval.HOUR, 100)]],
                ],
            },
        });
    });

    test("Setup attributes", async () => {
        const device = mockDevice({modelID: "", endpoints: [{inputClusters: ["haElectricalMeasurement"]}]});
        const deviceEp = device.endpoints[0];
        const coordinator = mockDevice({modelID: "", endpoints: [{}]});
        const coordinatorEp = coordinator.endpoints[0];
        const config = {min: 0, max: 10, change: 1};
        const expectedConfig = {maximumReportInterval: 10, minimumReportInterval: 0, reportableChange: 1};

        await setupAttributes(deviceEp, coordinator.endpoints[0], "haElectricalMeasurement", [
            {attribute: "acActivePowerOverload", ...config},
            {attribute: "acAlarmsMask", ...config},
            {attribute: "acCurrentDivisor", ...config},
            {attribute: "acCurrentMultiplier", ...config},
            {attribute: "acCurrentOverload", ...config},
            {attribute: "acFrequency", ...config},
        ]);

        expect(deviceEp.bind).toHaveBeenCalledTimes(1);
        expect(deviceEp.bind).toHaveBeenCalledWith("haElectricalMeasurement", coordinatorEp);

        expect(deviceEp.configureReporting).toHaveBeenCalledTimes(2);
        expect(deviceEp.configureReporting).toHaveBeenNthCalledWith(1, "haElectricalMeasurement", [
            {attribute: "acActivePowerOverload", ...expectedConfig},
            {attribute: "acAlarmsMask", ...expectedConfig},
            {attribute: "acCurrentDivisor", ...expectedConfig},
            {attribute: "acCurrentMultiplier", ...expectedConfig},
        ]);
        expect(deviceEp.configureReporting).toHaveBeenNthCalledWith(2, "haElectricalMeasurement", [
            {attribute: "acCurrentOverload", ...expectedConfig},
            {attribute: "acFrequency", ...expectedConfig},
        ]);

        expect(deviceEp.read).toHaveBeenCalledTimes(2);
        expect(deviceEp.read).toHaveBeenNthCalledWith(1, "haElectricalMeasurement", [
            "acActivePowerOverload",
            "acAlarmsMask",
            "acCurrentDivisor",
            "acCurrentMultiplier",
        ]);
        expect(deviceEp.read).toHaveBeenNthCalledWith(2, "haElectricalMeasurement", ["acCurrentOverload", "acFrequency"]);
    });

    test("raw attribute modern extends consume named custom-cluster read responses", async () => {
        const device = mockDevice({
            modelID: "TRETAKT Smart plug",
            manufacturerName: "IKEA of Sweden",
            endpoints: [{ID: 1, inputClusters: ["genOnOff"], inputClusterIDs: [0xfc85]}],
        });
        vi.spyOn(device, "save").mockImplementation(() => {});
        const coordinator = mockDevice({modelID: "", endpoints: [{}]});
        const definition = await findByDevice(device);

        await definition.configure?.(device, coordinator.endpoints[0], definition);

        expect(device.endpoints[0].read).toHaveBeenCalledWith("manuSpecificIkeaSmartPlug", [0]);
        expect(device.endpoints[0].read).toHaveBeenCalledWith("manuSpecificIkeaSmartPlug", [1]);

        const converters = definition.fromZigbee.filter((converter) => converter.cluster === "manuSpecificIkeaSmartPlug");
        expect(converters).toHaveLength(2);

        const childLock = converters.flatMap((converter) => {
            const result = converter.convert(definition, {data: {childLock: 0}, endpoint: device.endpoints[0]} as never, () => {}, {}, {
                device,
                state: {},
            } as never);
            return result === undefined ? [] : [result];
        });
        const ledEnable = converters.flatMap((converter) => {
            const result = converter.convert(definition, {data: {ledEnable: 1}, endpoint: device.endpoints[0]} as never, () => {}, {}, {
                device,
                state: {},
            } as never);
            return result === undefined ? [] : [result];
        });

        expect(childLock).toStrictEqual([{child_lock: "UNLOCK"}]);
        expect(ledEnable).toStrictEqual([{led_enable: "TRUE"}]);
    });

    test("pollControl sets intervals on configure and on device announce", async () => {
        const device = mockDevice(
            {modelID: "XHS2-SE", endpoints: [{ID: 1, inputClusters: ["genPowerCfg", "genPollCtrl", "msTemperatureMeasurement", "ssIasZone"]}]},
            "EndDevice",
        );
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        const expectIntervalsSet = () => {
            expect(endpoint.command).toHaveBeenCalledWith("genPollCtrl", "setLongPollInterval", {newLongPollInterval: 24});
            expect(endpoint.write).toHaveBeenCalledWith("genPollCtrl", {checkinInterval: 13200});
        };

        await definition.configure?.(device, endpoint, definition);
        expectIntervalsSet();

        vi.mocked(endpoint.command).mockClear();
        vi.mocked(endpoint.write).mockClear();
        await definition.onEvent?.({type: "deviceAnnounce", data: {device, deviceExposesChanged: () => {}, state: {}, options: {}}});
        expectIntervalsSet();
    });

    test("SR-ZG9001K8-DIM configures multi-endpoint bindings without throwing", async () => {
        const device = mockDevice({
            modelID: "ZG2833K8_EU05",
            endpoints: [
                {ID: 1, inputClusters: ["genPowerCfg"], outputClusters: ["genOnOff", "genLevelCtrl"]},
                {ID: 2, outputClusters: ["genOnOff", "genLevelCtrl"]},
                {ID: 3, outputClusters: ["genOnOff", "genLevelCtrl"]},
                {ID: 4, outputClusters: ["genOnOff", "genLevelCtrl"]},
            ],
        });
        const coordinator = mockDevice({modelID: "", endpoints: [{}]});
        const definition = await findByDevice(device);

        expect(definition.endpoint?.(device)).toStrictEqual({"1": 1, "2": 2, "3": 3, "4": 4});

        await definition.configure?.(device, coordinator.endpoints[0], definition);

        for (const id of [1, 2, 3, 4]) {
            const ep = device.getEndpoint(id);
            expect(ep.bind).toHaveBeenCalledWith("genOnOff", coordinator.endpoints[0]);
            expect(ep.bind).toHaveBeenCalledWith("genLevelCtrl", coordinator.endpoints[0]);
        }
    });
});
