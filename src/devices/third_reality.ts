import {Zcl} from "zigbee-herdsman";

import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as store from "../lib/store";
import type {
    Configure,
    Definition,
    DefinitionExposesFunction,
    DefinitionWithExtend,
    DummyDevice,
    Expose,
    Fz,
    KeyValue,
    KeyValueAny,
    ModernExtend,
    Zh,
} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

function conditionalPressure(): ModernExtend {
    const base = m.pressure();

    // Check whether any endpoint on the device has the msPressureMeasurement input cluster
    function deviceHasPressureCluster(device: Zh.Device | DummyDevice): boolean {
        if (utils.isDummyDevice(device)) return true; // docs generation: show it
        return device.endpoints?.some((ep: Zh.Endpoint) => ep.supportsInputCluster("msPressureMeasurement"));
    }

    const exposeFn: DefinitionExposesFunction = (device: Zh.Device | DummyDevice, options: KeyValue): Expose[] => {
        if (deviceHasPressureCluster(device)) {
            // Resolve the original exposes from m.pressure()
            const result: Expose[] = [];
            for (const item of base.exposes ?? []) {
                if (typeof item === "function") {
                    result.push(...item(device, options));
                } else {
                    result.push(item);
                }
            }
            return result;
        }
        return [];
    };

    return {
        ...base,
        // Replace static exposes with a dynamic function that checks the cluster
        exposes: [exposeFn],
        // Wrap each configure so it only runs when the cluster is present
        configure: (base.configure ?? []).map((configureFn): Configure => {
            return async (device: Zh.Device, coordinatorEndpoint: Zh.Endpoint, definition: Definition) => {
                if (deviceHasPressureCluster(device)) {
                    await configureFn(device, coordinatorEndpoint, definition);
                }
            };
        }),
        isModernExtend: true,
    };
}

interface ThirdAcceleration {
    attributes: {
        coolDownTime: number;
        xAxis: number;
        yAxis: number;
        zAxis: number;
        xAngle: number;
        yAngle: number;
        zAngle: number;
        sirenZoneid: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdSoilSensor {
    attributes: {
        celsiusDegreeCalibration: number;
        humidityCalibration: number;
        fahrenheitDegreeCalibration: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdMotionSensor {
    attributes: {
        coldDownTime: number;
        localRoutinTime: number;
        luxThreshold: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdMotionSensorGen2 {
    attributes: {
        sensitivity: number;
        coolDownTime: number;
        ledIndicator: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdMotionSpecialCluster {
    attributes: {
        coolDownTime: number;
        sirenZoneid: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdSirenSpecialCluster {
    attributes: {
        sirenWaitSeconds: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdGarageDoorSensor {
    attributes: {
        delayOpenAttrId: number;
        zclCabrationAttrId: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdButton {
    attributes: {
        cancelDoubleClick: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdAirQualitySensor {
    attributes: {
        vocIndex: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdDoorSensor {
    attributes: {
        delayOpenAttrId: number;
        sirenZoneid: number;
    };
    commands: never;
    commandResponses: never;
}

interface Third60gRadarSensor {
    attributes: {
        totalVolatileOrganicCompounds: number;
        presenceSensorDetectDistanceLevel: number;
        tvocSensorCalibration: number;
        tvocAlertThreshold: number;
        tvocAlertEnable: number;
        motionDetectSensitivityLevel: number;
        presenceDetectSensitivityLevel: number;
        presenceHoldTimeLevel: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdWateringKit {
    attributes: {
        wateringTimes: number;
        intervalDay: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdBlindGen2 {
    attributes: {
        infraredEnable: number;
        compensationSpeed: number;
        limitPosition: number;
        totalCycleTimes: number;
        lastRemainingBatteryPercentage: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdColorLight {
    attributes: {
        allowBind: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdWaterSensor {
    attributes: {
        sirenOnOff: number;
        sirenMinutes: number;
        sirenZoneid: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdPlug {
    attributes: {
        ledBrightness: number;
        resetTotalEnergy: number;
        countdownToTurnOff: number;
        countdownToTurnOn: number;
        redLedBrightness: number;
        meteringOnlyMode: number;
        overloadProtection: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdPlugGen3 {
    attributes: {
        ledBrightness: number;
        meteringOnlyMode: number;
        powerRiseThreshold: number;
        powerDropThreshold: number;
        resetTotalEnergy: number;
        countdownToTurnOff: number;
        countdownToTurnOn: number;
    };
    commands: never;
    commandResponses: never;
}

interface Third24gRadar {
    attributes: {
        sensorSensitive: number;
        sensorCalibration: number;
    };
    commands: never;
    commandResponses: never;
}

interface ThirdScaleSensor {
    attributes: {
        readWeight: number;
        attr2: number;
        attr3: number;
        attr4: number;
        attr5: number;
    };
    commands: never;
    commandResponses: never;
}

function thirdRealitySoilMoisture(): ModernExtend {
    const expose = e.soil_moisture().withAccess(ea.STATE_GET);

    const supportsNativeSoilMoisture = (device: Zh.Device | DummyDevice): boolean => {
        if (utils.isDummyDevice(device)) return true;
        return device.endpoints.some((endpoint) => endpoint.supportsInputCluster("msSoilMoisture"));
    };

    const getMeasurementEndpoint = (device: Zh.Device): Zh.Endpoint => {
        return (
            device.endpoints.find((endpoint) => endpoint.supportsInputCluster("msSoilMoisture")) ??
            device.endpoints.find((endpoint) => endpoint.supportsInputCluster("msRelativeHumidity")) ??
            device.endpoints[0]
        );
    };

    const hasMeasuredValue = (data: KeyValue): data is KeyValue & {measuredValue: number} => {
        if (!("measuredValue" in data)) return false;
        utils.assertNumber(data.measuredValue);
        return true;
    };

    return {
        exposes: [() => [expose]],
        fromZigbee: [
            {
                cluster: "msSoilMoisture",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (hasMeasuredValue(msg.data)) return {soil_moisture: msg.data.measuredValue / 100};
                },
            },
            {
                cluster: "msRelativeHumidity",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (!supportsNativeSoilMoisture(msg.device) && hasMeasuredValue(msg.data)) {
                        return {soil_moisture: msg.data.measuredValue / 100};
                    }
                },
            },
        ],
        toZigbee: [
            {
                key: ["soil_moisture"],
                convertGet: async (entity, key, meta) => {
                    const endpoint = getMeasurementEndpoint(meta.device);
                    await endpoint.read(supportsNativeSoilMoisture(meta.device) ? "msSoilMoisture" : "msRelativeHumidity", ["measuredValue"]);
                },
            },
        ],
        configure: [
            async (device: Zh.Device, coordinatorEndpoint: Zh.Endpoint) => {
                const endpoint = getMeasurementEndpoint(device);
                if (supportsNativeSoilMoisture(device)) {
                    await reporting.bind(endpoint, coordinatorEndpoint, ["msSoilMoisture"]);
                    await reporting.soil_moisture(endpoint);
                } else {
                    await reporting.bind(endpoint, coordinatorEndpoint, ["msRelativeHumidity"]);
                    await reporting.humidity(endpoint);
                }
            },
        ],
        isModernExtend: true,
    };
}

export const fzLocal = {
    thirdreality_acceleration: {
        cluster: "3rVirationSpecialcluster",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const payload: KeyValue = {};
            if (msg.data.xAxis) payload.x_axis = msg.data.xAxis;
            if (msg.data.yAxis) payload.y_axis = msg.data.yAxis;
            if (msg.data.zAxis) payload.z_axis = msg.data.zAxis;
            return payload;
        },
    } satisfies Fz.Converter<"3rVirationSpecialcluster", ThirdAcceleration, ["attributeReport", "readResponse"]>,
    thirdreality_private_motion_sensor: {
        cluster: "r3Specialcluster",
        type: "attributeReport",
        convert: (model, msg, publish, options, meta) => {
            const zoneStatus = msg.data[2] as number;
            return {occupancy: (zoneStatus & 1) > 0};
        },
    } satisfies Fz.Converter<"r3Specialcluster", ThirdMotionSensor, "attributeReport">,
    itcmdr_clicks: {
        cluster: "genMultistateInput",
        type: ["readResponse", "attributeReport"],
        convert: (model, msg, publish, options, meta) => {
            // No presentValue means no button press; otherwise the lookup below would fall through to "many"
            if (msg.data.presentValue === undefined) return;
            const lookup: KeyValueAny = {0: "hold", 1: "single", 2: "double", 3: "triple", 4: "quadruple", 255: "release"};
            const clicks = msg.data.presentValue;
            const action = lookup[clicks] ? lookup[clicks] : "many";
            return {action};
        },
    } satisfies Fz.Converter<"genMultistateInput", undefined, ["readResponse", "attributeReport"]>,
    scale_weight: {
        cluster: "3rScaleSensorcluster",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const data = msg.data as KeyValue;
            let gram: number | undefined;
            if (data.readWeight !== undefined) {
                gram = data.readWeight as number;
            } else if (data["1"] !== undefined) {
                gram = Number(data["1"]);
            } else if (data[1] !== undefined) {
                gram = Number(data[1]);
            }

            if (gram !== undefined) {
                const totalOunces = gram / 28.3495;
                const pound = Math.floor(totalOunces / 16);
                const ounce = Number.parseFloat((totalOunces % 16).toFixed(2));
                return {
                    weight: gram,
                    weight_pound_ounce: `${pound}lb ${ounce}oz`,
                };
            }
            return {};
        },
    } satisfies Fz.Converter<"3rScaleSensorcluster", ThirdScaleSensor, ["attributeReport", "readResponse"]>,
    thirdreality_keypad: {
        cluster: "ssIasAce",
        type: ["commandArm", "commandEmergency", "commandFire", "commandPanic", "commandGetPanelStatus"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.type === "commandArm") {
                const code = msg.data.code || "";
                const mode = msg.data.armmode;
                const lookup: KeyValueAny = {0: "disarm", 1: "arm_day_zones", 2: "arm_night_zones", 3: "arm_all_zones"};

                let notif: number;
                let resultText: string;

                // 状态按设备（IEEE 地址）隔离存储，多台 Keypad 互不影响。
                const isArmed = store.getValue(meta.device, "isArmed", false) as boolean;
                const savedArmCode = store.getValue(meta.device, "savedArmCode", "") as string;

                if (mode === 0) {
                    // disarm
                    if (!isArmed || code === savedArmCode) {
                        store.putValue(meta.device, "isArmed", false);
                        store.clearValue(meta.device, "savedArmCode");
                        notif = 0;
                        resultText = "disarm successful";
                    } else {
                        notif = 4;
                        const endpoint = msg.endpoint;
                        setTimeout(() => {
                            // armRsp is an IAS ACE server->client command; it must be sent via commandResponse,
                            // using endpoint.command would get UNSUP_COMMAND back from the device.
                            endpoint
                                .commandResponse("ssIasAce", "armRsp", {armnotification: 4}, {}, msg.meta.zclTransactionSequenceNumber)
                                .catch(() => {});
                        }, 200);
                        return {}; // ← return empty object, the frontend state won't change
                    }
                } else {
                    // arm
                    store.putValue(meta.device, "savedArmCode", code);
                    store.putValue(meta.device, "isArmed", true);
                    notif = mode;
                    resultText = lookup[mode];
                }

                // Delay the reply via setTimeout to avoid async issues.
                // armRsp is an IAS ACE server->client command; it must be sent via commandResponse.
                const endpoint = msg.endpoint;
                const seq = msg.meta.zclTransactionSequenceNumber;
                setTimeout(() => {
                    endpoint.commandResponse("ssIasAce", "armRsp", {armnotification: notif}, {}, seq).catch(() => {});
                }, 200);

                return {arm_action: resultText, arm_code: code};
            }
            if (msg.type === "commandGetPanelStatus") {
                // Keypad sends this after reboot to query panel status; reply with armRsp to sync state.
                // Don't overwrite arm_action, to avoid clobbering the previously saved arm/disarm state.
                const notif = store.getValue(meta.device, "isArmed", false) ? 1 : 0;
                const endpoint = msg.endpoint;
                const seq = msg.meta.zclTransactionSequenceNumber;
                setTimeout(() => {
                    // armRsp is a server->client command; use commandResponse to avoid UNSUP_COMMAND.
                    endpoint.commandResponse("ssIasAce", "armRsp", {armnotification: notif}, {}, seq).catch(() => {});
                }, 200);
                return {};
            }
        },
    } satisfies Fz.Converter<"ssIasAce", undefined, ["commandArm", "commandEmergency", "commandFire", "commandPanic", "commandGetPanelStatus"]>,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["3RSS009Z"],
        model: "3RSS009Z",
        vendor: "Third Reality",
        description: "Smart switch Gen3",
        ota: true,
        fromZigbee: [fz.on_off, fz.battery],
        toZigbee: [tz.on_off, tz.ignore_transition],
        exposes: [e.switch(), e.battery(), e.battery_voltage()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryPercentageRemaining"]);
            device.powerSource = "Battery";
            device.save();
        },
        extend: [
            m.deviceAddCustomCluster("3rSwitchGen3SpecialCluster", {
                name: "3rSwitchGen3SpecialCluster",
                ID: 0xff02,
                manufacturerCode: 0x1233,
                attributes: {
                    onToOffDelay: {name: "onToOffDelay", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    offToOnDelay: {name: "offToOnDelay", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
    },
    {
        zigbeeModel: ["3RSS008Z"],
        model: "3RSS008Z",
        vendor: "Third Reality",
        description: "RealitySwitch Plus",
        fromZigbee: [fz.on_off, fz.battery],
        toZigbee: [tz.on_off, tz.ignore_transition],
        meta: {battery: {voltageToPercentage: "3V_2100"}},
        exposes: [e.switch(), e.battery(), e.battery_voltage()],
    },
    {
        zigbeeModel: ["3RSS007Z"],
        model: "3RSS007Z",
        vendor: "Third Reality",
        description: "Smart light switch",
        extend: [m.onOff()],
        meta: {disableDefaultResponse: true},
    },
    {
        zigbeeModel: ["3RSL011Z"],
        model: "3RSL011Z",
        vendor: "Third Reality",
        description: "Smart light A19",
        extend: [m.light({colorTemp: {range: undefined}})],
    },
    {
        zigbeeModel: ["3RSL012Z"],
        model: "3RSL012Z",
        vendor: "Third Reality",
        description: "Smart light BR30",
        extend: [m.light({colorTemp: {range: undefined}})],
    },
    {
        zigbeeModel: ["3RWS18BZ"],
        model: "3RWS18BZ",
        vendor: "Third Reality",
        description: "Water sensor",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("3rWaterSensorcluster", {
                name: "3rWaterSensorcluster",
                ID: 0xff01,
                manufacturerCode: 0x1233,
                attributes: {
                    sirenOnOff: {name: "sirenOnOff", ID: 0x0010, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    sirenMinutes: {name: "sirenMinutes", ID: 0x0011, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    sirenZoneid: {name: "sirenZoneid", ID: 0x0004, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.onOff({powerOnBehavior: false}),
            m.iasZoneAlarm({
                zoneType: "water_leak",
                zoneAttributes: ["alarm_1", "battery_low"],
            }),
            m.battery(),
            m.forcePowerSource({powerSource: "Battery"}),
            m.binary<"3rWaterSensorcluster", ThirdWaterSensor>({
                name: "water_leak_buzzer",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rWaterSensorcluster",
                attribute: "sirenOnOff",
                description: "Turns the water-leak detection buzzer on or off.",
                access: "ALL",
            }),
            m.numeric<"3rWaterSensorcluster", ThirdWaterSensor>({
                name: "water_leak_buzzer_alarm_mode",
                unit: "min",
                valueMin: 0,
                valueMax: 255,
                cluster: "3rWaterSensorcluster",
                attribute: "sirenMinutes",
                description: "Sets the buzzers beeping mode for water-leak alerts.(0 = continuous;values = beeping duration (minutes).)",
                access: "ALL",
            }),
            m.numeric<"3rWaterSensorcluster", ThirdWaterSensor>({
                name: "siren_zone_id",
                unit: "",
                valueMin: 0,
                valueMax: 255,
                scale: 1,
                cluster: "3rWaterSensorcluster",
                attribute: "sirenZoneid",
                description: "Siren zone ID",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RWS0218Z"],
        model: "3RWS0218Z",
        vendor: "Third Reality",
        description: "Smart WaterLeak Sensor WL2",
        ota: true,
        extend: [m.iasZoneAlarm({zoneType: "water_leak", zoneAttributes: ["alarm_1"]}), m.battery()],
    },
    {
        zigbeeModel: ["3RMS16BZ"],
        model: "3RMS16BZ",
        vendor: "Third Reality",
        description: "Wireless motion sensor",
        fromZigbee: [fz.ias_occupancy_alarm_1, fz.battery],
        toZigbee: [],
        ota: true,
        exposes: [e.occupancy(), e.battery_low(), e.battery(), e.battery_voltage()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryPercentageRemaining"]);
            await endpoint.read<"3rMotionSpecialCluster", ThirdMotionSpecialCluster>("3rMotionSpecialCluster", ["coolDownTime"]);
            device.powerSource = "Battery";
            device.save();
        },
        extend: [
            m.deviceAddCustomCluster("3rMotionSpecialCluster", {
                name: "3rMotionSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1233,
                attributes: {
                    coolDownTime: {name: "coolDownTime", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    sirenZoneid: {name: "sirenZoneid", ID: 0x0004, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rMotionSpecialCluster", ThirdMotionSpecialCluster>({
                name: "cooldown",
                unit: "s",
                valueMin: 5,
                valueMax: 3600,
                cluster: "3rMotionSpecialCluster",
                attribute: "coolDownTime",
                description: "Cooldown time between motion detections (seconds, 5–3600, default: 30)",
                access: "ALL",
            }),
            m.numeric<"3rMotionSpecialCluster", ThirdMotionSpecialCluster>({
                name: "siren_zone_id",
                unit: "",
                valueMin: 0,
                valueMax: 255,
                scale: 1,
                cluster: "3rMotionSpecialCluster",
                attribute: "sirenZoneid",
                description: "Siren zone ID",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RSMR01067Z"],
        model: "3RSMR01067Z",
        vendor: "Third Reality",
        description: "Smart motion sensor R1",
        ota: true,
        extend: [
            m.forcePowerSource({powerSource: "Battery"}),
            m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1", "battery_low"]}),
            m.battery({voltage: true, percentageReporting: false}),
            m.deviceAddCustomCluster("3rRadarSpecialCluster", {
                name: "3rRadarSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    coolDownTime: {name: "coolDownTime", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
    },
    {
        zigbeeModel: ["3RMS26Z"],
        model: "3RMS26Z",
        vendor: "Third Reality",
        description: "Smart PIR Sensor Gen2",
        ota: true,
        extend: [
            m.forcePowerSource({powerSource: "Battery"}),
            m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1", "tamper"]}),
            m.battery(),
            m.illuminance(),
            m.deviceAddCustomCluster("3rMotionV2SpecialCluster", {
                name: "3rMotionV2SpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    sensitivity: {name: "sensitivity", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, min: 1, max: 5},
                    coolDownTime: {name: "coolDownTime", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, min: 0, max: 3600},
                    ledIndicator: {name: "ledIndicator", ID: 0x0002, type: Zcl.DataType.UINT8, write: true, min: 0, max: 1},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rMotionV2SpecialCluster", ThirdMotionSensorGen2>({
                name: "sensitivity",
                valueMin: 1,
                valueMax: 5,
                cluster: "3rMotionV2SpecialCluster",
                attribute: "sensitivity",
                description: "PIR sensor sensitivity level (1=lowest, 5=highest)",
                access: "ALL",
            }),
            m.numeric<"3rMotionV2SpecialCluster", ThirdMotionSensorGen2>({
                name: "cooldown",
                unit: "s",
                valueMin: 0,
                valueMax: 3600,
                cluster: "3rMotionV2SpecialCluster",
                attribute: "coolDownTime",
                description: "Cooldown time between motion detections (seconds)",
                access: "ALL",
            }),
            m.binary<"3rMotionV2SpecialCluster", ThirdMotionSensorGen2>({
                name: "led_indicator",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rMotionV2SpecialCluster",
                attribute: "ledIndicator",
                description: "LED indicator on motion detection",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RAQ1096Z"],
        model: "3RAQ1096Z",
        vendor: "Third Reality",
        description: "Smart air quality sensor",
        ota: true,
        extend: [
            m.temperature(),
            m.humidity(),
            m.co2(),
            m.deviceAddCustomCluster("3rAirQualitySensorCluster", {
                name: "3rAirQualitySensorCluster",
                ID: 0x042e,
                manufacturerCode: 0x1407,
                attributes: {
                    vocIndex: {
                        name: "vocIndex",
                        ID: 0x0100,
                        type: Zcl.DataType.UINT32,
                        max: 0xffffffff,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rAirQualitySensorCluster", ThirdAirQualitySensor>({
                name: "voc_index",
                cluster: "3rAirQualitySensorCluster",
                attribute: "vocIndex",
                unit: "VOC Index points",
                description: "Measured VOC Index",
                access: "STATE_GET",
            }),
        ],
    },
    {
        zigbeeModel: ["3RPL01084Z"],
        model: "3RPL01084Z",
        vendor: "Third Reality",
        description: "Multi-function smart presence sensor R3",
        ota: true,
        extend: [
            m.occupancy(),
            m.illuminance(),
            m.deviceAddCustomCluster("3r60gRadarSpecialCluster", {
                name: "3r60gRadarSpecialCluster",
                ID: 0x042e,
                manufacturerCode: 0x1407,
                attributes: {
                    totalVolatileOrganicCompounds: {
                        name: "totalVolatileOrganicCompounds",
                        ID: 0x0000,
                        type: Zcl.DataType.UINT32,
                        max: 0xffffffff,
                    },
                    presenceSensorDetectDistanceLevel: {
                        name: "presenceSensorDetectDistanceLevel",
                        ID: 0xf002,
                        type: Zcl.DataType.UINT8,
                        write: true,
                        min: 1,
                        max: 6,
                    },
                    tvocSensorCalibration: {name: "tvocSensorCalibration", ID: 0xf001, type: Zcl.DataType.UINT8, write: true, min: 1, max: 1},
                    tvocAlertThreshold: {name: "tvocAlertThreshold", ID: 0xf003, type: Zcl.DataType.UINT16, write: true, min: 3000, max: 50000},
                    motionDetectSensitivityLevel: {
                        name: "motionDetectSensitivityLevel",
                        ID: 0xf004,
                        type: Zcl.DataType.UINT8,
                        write: true,
                        min: 0,
                        max: 20,
                    },
                    presenceDetectSensitivityLevel: {
                        name: "presenceDetectSensitivityLevel",
                        ID: 0xf005,
                        type: Zcl.DataType.UINT8,
                        write: true,
                        min: 0,
                        max: 20,
                    },
                    presenceHoldTimeLevel: {name: "presenceHoldTimeLevel", ID: 0xf006, type: Zcl.DataType.UINT8, write: true, min: 1, max: 4},
                    tvocAlertEnable: {name: "tvocAlertEnable", ID: 0xf007, type: Zcl.DataType.UINT8, write: true, min: 0, max: 1},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "total_volatile_organic_compounds",
                cluster: "3r60gRadarSpecialCluster",
                attribute: "totalVolatileOrganicCompounds",
                unit: "ppb",
                description: "Measured TVOC value",
                access: "STATE_GET",
            }),
            m.enumLookup<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "tvoc_sensor_calibration",
                lookup: {Reset: 1},
                cluster: "3r60gRadarSpecialCluster",
                attribute: "tvocSensorCalibration",
                description: "TVOC sensor calibration",
                access: "ALL",
            }),
            m.numeric<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "presence_sensor_sensitivity",
                valueMin: 1,
                valueMax: 6,
                cluster: "3r60gRadarSpecialCluster",
                attribute: "presenceSensorDetectDistanceLevel",
                description: "Presence sensor detect distance level",
                access: "ALL",
            }),
            m.numeric<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "tvoc_alert_threshold",
                valueMin: 3000,
                valueMax: 50000,
                cluster: "3r60gRadarSpecialCluster",
                attribute: "tvocAlertThreshold",
                unit: "ppb",
                description: "TVOC alert threshold",
                access: "ALL",
            }),
            m.binary<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "tvoc_alert_enable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3r60gRadarSpecialCluster",
                attribute: "tvocAlertEnable",
                description: "TVOC alert enable",
                access: "ALL",
            }),
            m.numeric<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "motion_detect_sensitivity_level",
                valueMin: 0,
                valueMax: 20,
                cluster: "3r60gRadarSpecialCluster",
                attribute: "motionDetectSensitivityLevel",
                unit: "level",
                description: "Set motion detect sensitivity level",
                access: "ALL",
            }),
            m.numeric<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "presence_detect_sensitivity_level",
                valueMin: 0,
                valueMax: 20,
                cluster: "3r60gRadarSpecialCluster",
                attribute: "presenceDetectSensitivityLevel",
                unit: "level",
                description: "Set Presence detect sensitivity level",
                access: "ALL",
            }),
            m.numeric<"3r60gRadarSpecialCluster", Third60gRadarSensor>({
                name: "presence_hold_time_level",
                valueMin: 1,
                valueMax: 4,
                cluster: "3r60gRadarSpecialCluster",
                attribute: "presenceHoldTimeLevel",
                unit: "level",
                description: "Set Presence hold time level",
                access: "ALL",
            }),
            m.light({
                color: {modes: ["xy"], enhancedHue: true},
                colorTemp: {range: [154, 500]},
            }),
        ],
    },
    {
        zigbeeModel: ["3RDS17BZ"],
        model: "3RDS17BZ",
        vendor: "Third Reality",
        description: "Door sensor",
        fromZigbee: [fz.ias_contact_alarm_1, fz.battery],
        toZigbee: [],
        ota: true,
        exposes: [e.contact(), e.battery_low(), e.battery(), e.battery_voltage()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryPercentageRemaining"]);
            device.powerSource = "Battery";
            device.save();
        },
        extend: [
            m.deviceAddCustomCluster("3rDoorSpecialCluster", {
                name: "3rDoorSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1233,
                attributes: {
                    delayOpenAttrId: {name: "delayOpenAttrId", ID: 0x0000, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    sirenZoneid: {name: "sirenZoneid", ID: 0x0004, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rDoorSpecialCluster", ThirdDoorSensor>({
                name: "delay_open",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                scale: 1,
                cluster: "3rDoorSpecialCluster",
                attribute: "delayOpenAttrId",
                description: "Delay open time",
                access: "ALL",
            }),
            m.numeric<"3rDoorSpecialCluster", ThirdDoorSensor>({
                name: "siren_zone_id",
                unit: "",
                valueMin: 0,
                valueMax: 255,
                scale: 1,
                cluster: "3rDoorSpecialCluster",
                attribute: "sirenZoneid",
                description: "Siren zone ID",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RDTS01056Z"],
        model: "3RDTS01056Z",
        vendor: "Third Reality",
        description: "Garage door tilt sensor",
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"3rGarageDoorSpecialCluster", ThirdGarageDoorSensor>("3rGarageDoorSpecialCluster", ["delayOpenAttrId"]);
        },
        extend: [
            m.battery({percentageReporting: false}),
            m.forcePowerSource({powerSource: "Battery"}),
            m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1", "battery_low"]}),
            m.deviceAddCustomCluster("3rGarageDoorSpecialCluster", {
                name: "3rGarageDoorSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    delayOpenAttrId: {name: "delayOpenAttrId", ID: 0x0000, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    zclCabrationAttrId: {name: "zclCabrationAttrId", ID: 0x0003, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rGarageDoorSpecialCluster", ThirdGarageDoorSensor>({
                name: "delay_open",
                unit: "s",
                valueMin: 0,
                valueMax: 3600,
                cluster: "3rGarageDoorSpecialCluster",
                attribute: "delayOpenAttrId",
                description: "Delay before reporting the garage door as open (seconds, 0 = immediate, default: 0)",
                access: "ALL",
            }),
            m.enumLookup<"3rGarageDoorSpecialCluster", ThirdGarageDoorSensor>({
                name: "calibrate",
                lookup: {Calibrate: 1},
                cluster: "3rGarageDoorSpecialCluster",
                attribute: "zclCabrationAttrId",
                description: "Calibrate the garage door tilt sensor",
                access: "STATE_SET",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RSP019BZ"],
        model: "3RSP019BZ",
        vendor: "Third Reality",
        description: "Zigbee / BLE smart plug",
        extend: [
            m.onOff(),
            m.deviceAddCustomCluster("3rPlugGen1SpecialCluster", {
                name: "3rPlugGen1SpecialCluster",
                ID: 0xff03,
                manufacturerCode: 0x1233,
                attributes: {
                    onToOffDelay: {name: "onToOffDelay", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    offToOnDelay: {name: "offToOnDelay", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    allowBind: {name: "allowBind", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RSB015BZ"],
        model: "3RSB015BZ",
        vendor: "Third Reality",
        description: "Roller shade",
        fromZigbee: [fz.cover_position_tilt, fz.battery],
        toZigbee: [tz.cover_state, tz.cover_position_tilt],
        meta: {battery: {dontDividePercentage: false}},
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "closuresWindowCovering"]);
            await reporting.currentPositionLiftPercentage(endpoint);
            try {
                await reporting.batteryPercentageRemaining(endpoint);
            } catch {
                /* Fails for some*/
            }
        },
        exposes: [e.cover_position(), e.battery()],
        extend: [
            m.deviceAddCustomCluster("3rRollerShadeSpecialCluster", {
                name: "3rRollerShadeSpecialCluster",
                ID: 0xfff1,
                manufacturerCode: 0x1233,
                attributes: {
                    infraredOff: {name: "infraredOff", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    allowBind: {name: "allowBind", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
    },
    {
        zigbeeModel: ["TRZB3"],
        model: "TRZB3",
        vendor: "Third Reality",
        description: "Roller blind motor",
        extend: [m.battery()],
        fromZigbee: [fz.cover_position_tilt],
        toZigbee: [tz.cover_state, tz.cover_position_tilt],
        exposes: [e.cover_position()],
    },
    {
        zigbeeModel: ["3RSB02015Z"],
        model: "3RSB02015Z",
        vendor: "Third Reality",
        description: "Third Reality Blind Gen2",
        ota: true,
        extend: [
            m.battery(),
            m.windowCovering({controls: ["lift"]}),
            m.commandsWindowCovering({commands: ["open", "close", "stop"]}),
            m.deviceAddCustomCluster("3rSmartBlindGen2SpecialCluster", {
                name: "3rSmartBlindGen2SpecialCluster",
                ID: 0xfff1,
                manufacturerCode: 0x1233,
                attributes: {
                    infraredEnable: {name: "infraredEnable", ID: 0x0000, type: 0x20, write: true, min: 0, max: 1},
                    compensationSpeed: {name: "compensationSpeed", ID: 0x0001, type: 0x28, write: true, min: -100, max: 100},
                    limitPosition: {name: "limitPosition", ID: 0x0002, type: 0x21, write: true, min: 50, max: 4100},
                    totalCycleTimes: {name: "totalCycleTimes", ID: 0x0003, type: 0x21, write: true, min: 200, max: 334},
                    lastRemainingBatteryPercentage: {name: "lastRemainingBatteryPercentage", ID: 0x0004, type: 0x20, write: true, min: 0, max: 100},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.binary<"3rSmartBlindGen2SpecialCluster", ThirdBlindGen2>({
                name: "ir_remote",
                valueOn: ["ON", 0x00],
                valueOff: ["OFF", 0x01],
                cluster: "3rSmartBlindGen2SpecialCluster",
                attribute: "infraredEnable",
                description: "IR Remote Function Enable/Disable",
            }),
            m.numeric<"3rSmartBlindGen2SpecialCluster", ThirdBlindGen2>({
                name: "bottom_balance_adjustment",
                valueMin: -100,
                valueMax: 100,
                cluster: "3rSmartBlindGen2SpecialCluster",
                attribute: "compensationSpeed",
                description: "Adjusts the left-right balance of the shade's bottom bar(turns -100 ~ 100).",
                access: "ALL",
            }),
            m.numeric<"3rSmartBlindGen2SpecialCluster", ThirdBlindGen2>({
                name: "preset_bottom_position",
                valueMin: 50,
                valueMax: 4100,
                cluster: "3rSmartBlindGen2SpecialCluster",
                attribute: "limitPosition",
                description: "Preset the bottom limit position of the blind",
                access: "ALL",
            }),
            m.numeric<"3rSmartBlindGen2SpecialCluster", ThirdBlindGen2>({
                name: "estimated_usable_curtain_cycles",
                valueMin: 200,
                valueMax: 334,
                cluster: "3rSmartBlindGen2SpecialCluster",
                attribute: "totalCycleTimes",
                description:
                    "Indicates the estimated number of remaining curtain cycles, used to gauge the battery charge level(based on battery level).",
                access: "ALL",
            }),
            m.numeric<"3rSmartBlindGen2SpecialCluster", ThirdBlindGen2>({
                name: "battery_level_at_last_power_off",
                valueMin: 0,
                valueMax: 100,
                cluster: "3rSmartBlindGen2SpecialCluster",
                attribute: "lastRemainingBatteryPercentage",
                description:
                    "Stores the battery level recorded at the moment of the last power-off, used to help estimate the current battery capacity.",
                access: "STATE_GET",
            }),
        ],
    },
    {
        zigbeeModel: ["3RSB22BZ"],
        model: "3RSB22BZ",
        vendor: "Third Reality",
        description: "Smart button",
        fromZigbee: [fzLocal.itcmdr_clicks],
        ota: true,
        exposes: [e.action(["single", "double", "hold", "release"])],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"3rButtonSpecialCluster", ThirdButton>("3rButtonSpecialCluster", ["cancelDoubleClick"]);
        },
        extend: [
            m.battery(),
            m.forcePowerSource({powerSource: "Battery"}),
            m.deviceAddCustomCluster("3rButtonSpecialCluster", {
                name: "3rButtonSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1233,
                attributes: {
                    cancelDoubleClick: {name: "cancelDoubleClick", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.binary<"3rButtonSpecialCluster", ThirdButton>({
                name: "cancel_double_click",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rButtonSpecialCluster",
                attribute: "cancelDoubleClick",
                description: "When ON, disables double click detection for faster single click response (default: OFF)",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RSB01085Z"],
        model: "3RSB01085Z",
        vendor: "Third Reality",
        description: "Smart Scene Button S3",
        ota: true,
        extend: [
            m.deviceEndpoints({endpoints: {1: 1, 2: 2, 3: 3}}),
            m.actionEnumLookup({
                endpointNames: ["1", "2", "3"],
                cluster: "genMultistateInput",
                attribute: "presentValue",
                actionLookup: {release: 255, single: 1, double: 2, hold: 0},
            }),
            m.identify(),
            m.battery(),
        ],
    },
    {
        zigbeeModel: ["3RTHS24BZ"],
        model: "3RTHS24BZ",
        vendor: "Third Reality",
        description: "Temperature and humidity sensor",
        extend: [
            m.temperature(),
            m.humidity(),
            m.battery(),
            m.forcePowerSource({powerSource: "Battery"}),
            m.deviceAddCustomCluster("3rSpecialCluster", {
                name: "3rSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1233,
                attributes: {
                    celsiusDegreeCalibration: {name: "celsiusDegreeCalibration", ID: 0x0031, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x0032, type: Zcl.DataType.INT16, write: true, min: -32768},
                    fahrenheitDegreeCalibration: {
                        name: "fahrenheitDegreeCalibration",
                        ID: 0x0033,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RRE0194Z"],
        model: "3RRE0194Z",
        vendor: "Third Reality, Inc",
        description: "Smart Outdoor Repeater",
        extend: [m.onOff(), m.battery()],
        ota: true,
    },
    {
        zigbeeModel: ["3RTHS0324Z"],
        model: "3RTHS0324Z",
        vendor: "Third Reality",
        description: "Temperature and Humidity Sensor Lite Gen2",
        extend: [
            m.deviceAddCustomCluster("3rSpecialCluster", {
                name: "3rSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    celsiusDegreeCalibration: {name: "celsiusDegreeCalibration", ID: 0x0031, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x0032, type: Zcl.DataType.INT16, write: true, min: -32768},
                    fahrenheitDegreeCalibration: {
                        name: "fahrenheitDegreeCalibration",
                        ID: 0x0033,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery(),
            m.temperature(),
            m.humidity(),
            m.commandsOnOff(),
            m.numeric<"3rSpecialCluster", ThirdSoilSensor>({
                name: "celsius_degree_calibration",
                unit: "°C",
                valueMin: -200,
                valueMax: 200,
                scale: 100,
                cluster: "3rSpecialCluster",
                attribute: "celsiusDegreeCalibration",
                description: "Celsius degree calibration",
                access: "ALL",
            }),
            m.numeric<"3rSpecialCluster", ThirdSoilSensor>({
                name: "humidity_calibration",
                unit: "%",
                valueMin: -100,
                valueMax: 100,
                scale: 100,
                cluster: "3rSpecialCluster",
                attribute: "humidityCalibration",
                description: "Humidity calibration",
                access: "ALL",
            }),
            m.numeric<"3rSpecialCluster", ThirdSoilSensor>({
                name: "fahrenheit_degree_calibration",
                unit: "°F",
                valueMin: -200,
                valueMax: 200,
                scale: 100,
                cluster: "3rSpecialCluster",
                attribute: "fahrenheitDegreeCalibration",
                description: "Fahrenheit degree calibration",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RSM0147Z"],
        model: "3RSM0147Z",
        vendor: "Third Reality",
        description: "Smart Soil Moisture Sensor",
        extend: [
            m.temperature(),
            thirdRealitySoilMoisture(),
            m.battery(),
            m.deviceAddCustomCluster("3rSoilSpecialCluster", {
                name: "3rSoilSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    celsiusDegreeCalibration: {name: "celsiusDegreeCalibration", ID: 0x0031, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x0032, type: Zcl.DataType.INT16, write: true, min: -32768},
                    fahrenheitDegreeCalibration: {
                        name: "fahrenheitDegreeCalibration",
                        ID: 0x0033,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RSM0347Z"],
        model: "3RSM0347Z",
        vendor: "Third Reality",
        description: "Smart Soil Moisture Sensor Gen2",
        extend: [
            m.battery(),
            m.temperature(),
            m.soilMoisture(),
            m.deviceAddCustomCluster("3rSoilGen2SpecialCluster", {
                name: "3rSoilGen2SpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    celsiusDegreeCalibration: {name: "celsiusDegreeCalibration", ID: 0x0031, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x0032, type: Zcl.DataType.INT16, write: true, min: -32768},
                    fahrenheitDegreeCalibration: {
                        name: "fahrenheitDegreeCalibration",
                        ID: 0x0033,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rSoilGen2SpecialCluster", ThirdSoilSensor>({
                name: "celsius_degree_calibration",
                unit: "°C",
                valueMin: -200,
                valueMax: 200,
                scale: 100,
                cluster: "3rSoilGen2SpecialCluster",
                attribute: "celsiusDegreeCalibration",
                description: "Celsius degree calibration",
                access: "ALL",
            }),
            m.numeric<"3rSoilGen2SpecialCluster", ThirdSoilSensor>({
                name: "humidity_calibration",
                unit: "%",
                valueMin: -100,
                valueMax: 100,
                scale: 100,
                cluster: "3rSoilGen2SpecialCluster",
                attribute: "humidityCalibration",
                description: "Humidity calibration",
                access: "ALL",
            }),
            m.numeric<"3rSoilGen2SpecialCluster", ThirdSoilSensor>({
                name: "fahrenheit_degree_calibration",
                unit: "°F",
                valueMin: -200,
                valueMax: 200,
                scale: 100,
                cluster: "3rSoilGen2SpecialCluster",
                attribute: "fahrenheitDegreeCalibration",
                description: "Fahrenheit degree calibration",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RTHS0224Z"],
        model: "3RTHS0224Z",
        vendor: "Third Reality",
        description: "Temperature and humidity sensor lite",
        extend: [
            m.temperature(),
            m.humidity(),
            m.battery(),
            m.deviceAddCustomCluster("3rSpecialCluster", {
                name: "3rSpecialCluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    celsiusDegreeCalibration: {name: "celsiusDegreeCalibration", ID: 0x0031, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x0032, type: Zcl.DataType.INT16, write: true, min: -32768},
                    fahrenheitDegreeCalibration: {
                        name: "fahrenheitDegreeCalibration",
                        ID: 0x0033,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RWK0148Z"],
        model: "3RWK0148Z",
        vendor: "Third Reality",
        description: "Smart watering kit",
        extend: [
            m.battery({percentage: true, voltage: true, lowStatus: true, percentageReporting: true}),
            m.onOff({powerOnBehavior: false}),
            m.iasZoneAlarm({
                zoneType: "generic",
                zoneAttributes: ["alarm_1"],
                description: "Water shortage warning",
            }),
            m.deviceAddCustomCluster("3rWateringSpecialCluster", {
                name: "3rWateringSpecialCluster",
                ID: 0xfff2,
                manufacturerCode: 0x1407,
                attributes: {
                    wateringTimes: {name: "wateringTimes", ID: 0x0000, type: Zcl.DataType.UINT16, write: true, min: 1, max: 1800},
                    intervalDay: {name: "intervalDay", ID: 0x0001, type: Zcl.DataType.UINT8, write: true, min: 0, max: 30},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rWateringSpecialCluster", ThirdWateringKit>({
                name: "watering_times",
                cluster: "3rWateringSpecialCluster",
                attribute: "wateringTimes",
                valueMin: 1,
                valueMax: 1800,
                unit: "s",
                description: "watering times",
                access: "ALL",
            }),
            m.numeric<"3rWateringSpecialCluster", ThirdWateringKit>({
                name: "interval_day",
                cluster: "3rWateringSpecialCluster",
                attribute: "intervalDay",
                valueMin: 0,
                valueMax: 30,
                unit: "Day",
                description: "interval day",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RSP02028BZ"],
        model: "3RSP02028BZ",
        vendor: "Third Reality",
        description: "Zigbee / BLE smart plug with power",
        fromZigbee: [fz.on_off, fz.electrical_measurement, fz.metering, fz.power_on_behavior],
        toZigbee: [
            tz.on_off,
            tz.power_on_behavior,
            tz.electrical_measurement_power,
            tz.currentsummdelivered,
            tz.acvoltage,
            tz.accurrent,
            tz.frequency,
            tz.powerfactor,
        ],
        ota: true,
        exposes: [
            e.switch(),
            e.power_on_behavior(),
            e.ac_frequency().withAccess(ea.STATE_GET),
            e.power().withAccess(ea.STATE_GET),
            e.power_factor().withAccess(ea.STATE_GET),
            e.energy().withAccess(ea.STATE_GET),
            e.current().withAccess(ea.STATE_GET),
            e.voltage().withAccess(ea.STATE_GET),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "haElectricalMeasurement", "seMetering"]);
            await endpoint.read("haElectricalMeasurement", ["acPowerMultiplier", "acPowerDivisor"]);
            await reporting.onOff(endpoint);
            await reporting.activePower(endpoint, {change: 10});
            await reporting.rmsCurrent(endpoint, {change: 50});
            await reporting.rmsVoltage(endpoint, {change: 5});
            await reporting.readMeteringMultiplierDivisor(endpoint);
            await endpoint.read<"3rPlugGen2SpecialCluster", ThirdPlug>("3rPlugGen2SpecialCluster", [
                "countdownToTurnOff",
                "countdownToTurnOn",
                "ledBrightness",
            ]);
            endpoint.saveClusterAttributeKeyValue("seMetering", {divisor: 3600000, multiplier: 1});
            endpoint.saveClusterAttributeKeyValue("haElectricalMeasurement", {
                acVoltageMultiplier: 1,
                acVoltageDivisor: 10,
                acCurrentMultiplier: 1,
                acCurrentDivisor: 1000,
                acPowerMultiplier: 1,
                acPowerDivisor: 10,
            });
            device.save();
        },
        extend: [
            m.deviceAddCustomCluster("3rPlugGen2SpecialCluster", {
                name: "3rPlugGen2SpecialCluster",
                ID: 0xff03,
                manufacturerCode: 0x1233,
                attributes: {
                    resetTotalEnergy: {name: "resetTotalEnergy", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    countdownToTurnOff: {name: "countdownToTurnOff", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    countdownToTurnOn: {name: "countdownToTurnOn", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    allowBind: {name: "allowBind", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    ledBrightness: {name: "ledBrightness", ID: 0x0010, type: Zcl.DataType.UINT8, write: true, max: 0x64},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rPlugGen2SpecialCluster", ThirdPlug>({
                name: "led_brightness",
                unit: "%",
                valueMin: 0,
                valueMax: 100,
                cluster: "3rPlugGen2SpecialCluster",
                attribute: "ledBrightness",
                description: "Red indicator LED brightness (0–100%, default: 100)",
                access: "ALL",
            }),
            m.enumLookup<"3rPlugGen2SpecialCluster", ThirdPlug>({
                name: "reset_total_energy",
                lookup: {Reset: 1},
                cluster: "3rPlugGen2SpecialCluster",
                attribute: "resetTotalEnergy",
                description: "Reset the sum of consumed energy",
                access: "STATE_SET",
            }),
            m.numeric<"3rPlugGen2SpecialCluster", ThirdPlug>({
                name: "countdown_to_turn_off",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                cluster: "3rPlugGen2SpecialCluster",
                attribute: "countdownToTurnOff",
                description: "Countdown timer to automatically turn the plug off (seconds, 0 = disabled, default: 0)",
                access: "ALL",
            }),
            m.numeric<"3rPlugGen2SpecialCluster", ThirdPlug>({
                name: "countdown_to_turn_on",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                cluster: "3rPlugGen2SpecialCluster",
                attribute: "countdownToTurnOn",
                description: "Countdown timer to automatically turn the plug on (seconds, 0 = disabled, default: 0)",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RSP02064Z", "3RSPU01080Z", "3RSPE02065Z", "3RSP0186Z", "3RSPJ0187Z"],
        model: "3RSP02064Z",
        vendor: "Third Reality",
        description: "Smart Plug Gen3",
        whiteLabel: [
            {vendor: "Third Reality", model: "3RSPU01080Z", description: "Smart Plug UZ1", fingerprint: [{modelID: "3RSPU01080Z"}]},
            {vendor: "Third Reality", model: "3RSPE02065Z", description: "Smart Plug E3", fingerprint: [{modelID: "3RSPE02065Z"}]},
            {vendor: "Third Reality", model: "3RSP0186Z", description: " Smart Plug C1", fingerprint: [{modelID: "3RSP0186Z"}]},
            {vendor: "Third Reality", model: "3RSPJ0187Z", description: "Smart Plug J1", fingerprint: [{modelID: "3RSPJ0187Z"}]},
        ],
        extend: [
            m.onOff(),
            m.electricityMeter({acFrequency: true, powerFactor: true}),
            m.deviceAddCustomCluster("3rPlugGen3Specialcluster", {
                name: "3rPlugGen3Specialcluster",
                ID: 0xff03,
                manufacturerCode: 0x1407,
                attributes: {
                    resetTotalEnergy: {name: "resetTotalEnergy", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    countdownToTurnOff: {name: "countdownToTurnOff", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    countdownToTurnOn: {name: "countdownToTurnOn", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    allowBind: {name: "allowBind", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    powerRiseThreshold: {name: "powerRiseThreshold", ID: 0x0040, type: Zcl.DataType.UINT16, write: true, min: 0x01, max: 0xc80},
                    powerDropThreshold: {name: "powerDropThreshold", ID: 0x0041, type: Zcl.DataType.UINT16, write: true, min: 0x01, max: 0xc80},
                    meteringOnlyMode: {name: "meteringOnlyMode", ID: 0x0050, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.deviceAddCustomCluster("genBasic", {
                name: "genBasic",
                ID: Zcl.Clusters.genBasic.ID,
                attributes: {
                    ledBrightness: {name: "ledBrightness", ID: 0xff01, type: Zcl.DataType.UINT8, manufacturerCode: 0x1407, write: true, max: 0x64},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"genBasic", ThirdPlugGen3>({
                name: "led_brightness",
                unit: "%",
                valueMin: 0,
                valueMax: 100,
                cluster: "genBasic",
                attribute: "ledBrightness",
                description: "Set the brightness of LED",
                access: "ALL",
            }),
            m.enumLookup<"3rPlugGen3Specialcluster", ThirdPlugGen3>({
                name: "reset_total_energy",
                lookup: {Reset: 1},
                cluster: "3rPlugGen3Specialcluster",
                attribute: "resetTotalEnergy",
                description: "Reset the sum of consumed energy",
                access: "ALL",
            }),
            m.binary<"3rPlugGen3Specialcluster", ThirdPlugGen3>({
                name: "metering_only_mode",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rPlugGen3Specialcluster",
                attribute: "meteringOnlyMode",
                description: "When enabled, the device enters metering-only mode and the relay is forced to stay ON.",
                access: "ALL",
            }),
            m.numeric<"3rPlugGen3Specialcluster", ThirdPlugGen3>({
                name: "countdown_to_turn_off",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                cluster: "3rPlugGen3Specialcluster",
                attribute: "countdownToTurnOff",
                description: "(ON-OFF)",
                access: "ALL",
            }),
            m.numeric<"3rPlugGen3Specialcluster", ThirdPlugGen3>({
                name: "countdown_to_turn_on",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                cluster: "3rPlugGen3Specialcluster",
                attribute: "countdownToTurnOn",
                description: "(OFF-ON)",
                access: "ALL",
            }),
            m.numeric<"3rPlugGen3Specialcluster", ThirdPlugGen3>({
                name: "power_rise_threshold",
                unit: "w",
                valueMin: 1,
                valueMax: 3200,
                cluster: "3rPlugGen3Specialcluster",
                attribute: "powerRiseThreshold",
                description: "Reports sudden power changes. Power rise and fall alerts can be enabled separately. Threshold adjustable.",
                access: "ALL",
            }),
            m.numeric<"3rPlugGen3Specialcluster", ThirdPlugGen3>({
                name: "power_drop_threshold",
                unit: "w",
                valueMin: 1,
                valueMax: 3200,
                cluster: "3rPlugGen3Specialcluster",
                attribute: "powerDropThreshold",
                description: "Reports sudden power changes. Power rise and drop alerts can be enabled separately. Threshold adjustable.",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RDP01072Z", "3RWP01073Z", "3RWP2073Z"],
        model: "3RDP01072Z",
        vendor: "Third Reality",
        description: "Smart Dual Plug ZP1",
        ota: true,
        whiteLabel: [
            {vendor: "Third Reality", model: "3RWP01073Z", description: "Smart Wall Plug ZW1", fingerprint: [{modelID: "3RWP01073Z"}]},
            {vendor: "Third Reality", model: "3RWP2073Z", description: "Smart Wall Outlet PZ21", fingerprint: [{modelID: "3RWP2073Z"}]},
        ],
        extend: [
            m.deviceEndpoints({endpoints: {1: 1, 2: 2}}),
            m.onOff({endpointNames: ["1"], description: "On/off state of the switch left/bottom"}),
            m.electricityMeter({acFrequency: true, powerFactor: true, endpointNames: ["1"], energy: {divisor: 1000, multiplier: 1}}),
            m.onOff({endpointNames: ["2"], description: "On/off state of the switch right/top"}),
            m.electricityMeter({acFrequency: true, powerFactor: true, endpointNames: ["2"], energy: {divisor: 1000, multiplier: 1}}),
            m.deviceAddCustomCluster("3rDualPlugSpecialcluster", {
                name: "3rDualPlugSpecialcluster",
                ID: 0xff03,
                manufacturerCode: 0x1407,
                attributes: {
                    resetTotalEnergy: {name: "resetTotalEnergy", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    countdownToTurnOff: {name: "countdownToTurnOff", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    countdownToTurnOn: {name: "countdownToTurnOn", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    meteringOnlyMode: {name: "meteringOnlyMode", ID: 0x0050, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    overloadProtection: {name: "overloadProtection", ID: 0x0060, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.deviceAddCustomCluster("genBasic", {
                name: "genBasic",
                ID: 0x0000,
                attributes: {
                    redLedBrightness: {
                        name: "redLedBrightness",
                        ID: 0xff01,
                        type: Zcl.DataType.UINT8,
                        manufacturerCode: 0x1407,
                        write: true,
                        min: 0,
                        max: 100,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
            m.enumLookup<"3rDualPlugSpecialcluster", ThirdPlug>({
                endpointName: "1",
                name: "reset_total_energy",
                lookup: {Reset: 1},
                cluster: "3rDualPlugSpecialcluster",
                attribute: "resetTotalEnergy",
                description: "Reset the sum of consumed energy",
                access: "ALL",
            }),
            m.binary<"3rDualPlugSpecialcluster", ThirdPlug>({
                endpointName: "1",
                name: "metering_only_mode",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rDualPlugSpecialcluster",
                attribute: "meteringOnlyMode",
                description: "When enabled, the device enters metering-only mode and the relay is forced to stay ON.",
                access: "ALL",
            }),
            m.binary<"3rDualPlugSpecialcluster", ThirdPlug>({
                name: "overload_protection",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rDualPlugSpecialcluster",
                attribute: "overloadProtection",
                description:
                    "When enabled, the device will automatically turn off the relay if the power consumption exceeds the threshold(16A 2min).",
                access: "ALL",
            }),
            m.numeric<"3rDualPlugSpecialcluster", ThirdPlug>({
                name: "countdown_time_on_to_off",
                endpointNames: ["1"],
                unit: "s",
                valueMin: 0,
                valueMax: 60000,
                cluster: "3rDualPlugSpecialcluster",
                attribute: "countdownToTurnOff",
                description: "(ON-OFF)",
                access: "ALL",
            }),
            m.numeric<"3rDualPlugSpecialcluster", ThirdPlug>({
                name: "countdown_time_off_to_on",
                endpointNames: ["1"],
                unit: "s",
                valueMin: 0,
                valueMax: 60000,
                cluster: "3rDualPlugSpecialcluster",
                attribute: "countdownToTurnOn",
                description: "(OFF-ON)",
                access: "ALL",
            }),
            m.enumLookup<"3rDualPlugSpecialcluster", ThirdPlug>({
                endpointName: "2",
                name: "reset_total_energy",
                lookup: {Reset: 1},
                cluster: "3rDualPlugSpecialcluster",
                attribute: "resetTotalEnergy",
                description: "Reset the sum of consumed energy",
                access: "ALL",
            }),
            m.binary<"3rDualPlugSpecialcluster", ThirdPlug>({
                endpointName: "2",
                name: "metering_only_mode",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "3rDualPlugSpecialcluster",
                attribute: "meteringOnlyMode",
                description: "When enabled, the device enters metering-only mode and the relay is forced to stay ON.",
                access: "ALL",
            }),
            m.numeric<"3rDualPlugSpecialcluster", ThirdPlug>({
                name: "countdown_time_on_to_off",
                endpointNames: ["2"],
                unit: "s",
                valueMin: 0,
                valueMax: 60000,
                cluster: "3rDualPlugSpecialcluster",
                attribute: "countdownToTurnOff",
                description: "(ON-OFF)",
                access: "ALL",
            }),
            m.numeric<"3rDualPlugSpecialcluster", ThirdPlug>({
                name: "countdown_time_off_to_on",
                endpointNames: ["2"],
                unit: "s",
                valueMin: 0,
                valueMax: 60000,
                cluster: "3rDualPlugSpecialcluster",
                attribute: "countdownToTurnOn",
                description: "(OFF-ON)",
                access: "ALL",
            }),
            m.numeric<"genBasic", ThirdPlug>({
                name: "red_led_brightness",
                unit: "%",
                valueMin: 0,
                valueMax: 100,
                cluster: "genBasic",
                attribute: "redLedBrightness",
                description: "Set red led brightness",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RVS01031Z"],
        model: "3RVS01031Z",
        vendor: "Third Reality",
        description: "Zigbee vibration sensor",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("3rVirationSpecialcluster", {
                name: "3rVirationSpecialcluster",
                ID: 0xfff1,
                manufacturerCode: 0x1233,
                attributes: {
                    coolDownTime: {name: "coolDownTime", ID: 0x0004, type: Zcl.DataType.UINT16, write: true, max: 7200},
                    xAxis: {name: "xAxis", ID: 0x0001, type: Zcl.DataType.INT16},
                    yAxis: {name: "yAxis", ID: 0x0002, type: Zcl.DataType.INT16},
                    zAxis: {name: "zAxis", ID: 0x0003, type: Zcl.DataType.INT16},
                    xAngle: {name: "xAngle", ID: 0x0005, type: Zcl.DataType.INT16},
                    yAngle: {name: "yAngle", ID: 0x0006, type: Zcl.DataType.INT16},
                    zAngle: {name: "zAngle", ID: 0x0007, type: Zcl.DataType.INT16},
                    sirenZoneid: {name: "sirenZoneid", ID: 0x0008, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery({voltage: true, percentageReporting: false}),
            m.iasZoneAlarm({
                zoneType: "vibration",
                zoneAttributes: ["alarm_1", "battery_low"],
            }),
            m.numeric<"3rVirationSpecialcluster", ThirdAcceleration>({
                name: "cool_down_time",
                unit: "s",
                valueMin: 0,
                valueMax: 7200,
                cluster: "3rVirationSpecialcluster",
                attribute: "coolDownTime",
                description: "coolDownTime",
                access: "ALL",
            }),
            m.numeric<"3rVirationSpecialcluster", ThirdAcceleration>({
                name: "x_axis",
                cluster: "3rVirationSpecialcluster",
                attribute: "xAxis",
                description: "X axis acceleration",
                access: "STATE_GET",
            }),
            m.numeric<"3rVirationSpecialcluster", ThirdAcceleration>({
                name: "y_axis",
                cluster: "3rVirationSpecialcluster",
                attribute: "yAxis",
                description: "Y axis acceleration",
                access: "STATE_GET",
            }),
            m.numeric<"3rVirationSpecialcluster", ThirdAcceleration>({
                name: "z_axis",
                cluster: "3rVirationSpecialcluster",
                attribute: "zAxis",
                description: "Z axis acceleration",
                access: "STATE_GET",
            }),
            m.numeric<"3rVirationSpecialcluster", ThirdAcceleration>({
                name: "siren_zone_id",
                unit: "",
                valueMin: 0,
                valueMax: 255,
                scale: 1,
                cluster: "3rVirationSpecialcluster",
                attribute: "sirenZoneid",
                description: "Siren zone ID",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RSNL02043Z"],
        model: "3RSNL02043Z",
        vendor: "Third Reality",
        description: "Zigbee multi-function night light",
        ota: true,
        extend: [
            m.light({color: true}),
            m.deviceAddCustomCluster("r3Specialcluster", {
                name: "r3Specialcluster",
                ID: 0xfc00,
                manufacturerCode: 0x130d,
                attributes: {
                    coldDownTime: {name: "coldDownTime", ID: 0x0003, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    localRoutinTime: {name: "localRoutinTime", ID: 0x0004, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    luxThreshold: {name: "luxThreshold", ID: 0x0005, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.illuminance(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
        fromZigbee: [fzLocal.thirdreality_private_motion_sensor, fz.ias_occupancy_alarm_1_report],
        exposes: [e.occupancy()],
    },
    {
        zigbeeModel: ["3RCB01057Z", "3RCB02070Z", "3RCB1095Z", "3RCB1097Z", "3RCB1106Z"],
        model: "3RCB01057Z",
        vendor: "Third Reality",
        description: "Smart Color Bulb ZL1",
        whiteLabel: [
            {vendor: "Third Reality", model: "3RCB02070Z", description: "Smart Color Bulb ZL4", fingerprint: [{modelID: "3RCB02070Z"}]},
            {vendor: "Third Reality", model: "3RCB1095Z", description: "Smart Color Bulb ZL2", fingerprint: [{modelID: "3RCB1095Z"}]},
            {vendor: "Third Reality", model: "3RCB1097Z", description: "Smart Color Bulb LZ12", fingerprint: [{modelID: "3RCB1097Z"}]},
            {vendor: "Third Reality", model: "3RCB1106Z", description: "Smart Color Bulb LZ10", fingerprint: [{modelID: "3RCB1106Z"}]},
        ],
        ota: true,
        extend: [
            m.light({colorTemp: {range: [142, 454]}, color: {modes: ["xy", "hs"], enhancedHue: false}}),
            m.deviceAddCustomCluster("3rColorLightSpecialCluster", {
                name: "3rColorLightSpecialCluster",
                ID: 0xff04,
                manufacturerCode: 0x1407,
                attributes: {
                    allowBind: {name: "allowBind", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0x01},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.enumLookup<"3rColorLightSpecialCluster", ThirdColorLight>({
                name: "start_bind",
                lookup: {StartBind: 1},
                cluster: "3rColorLightSpecialCluster",
                attribute: "allowBind",
                description: "Start bind the light to the controller",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RAS1098Z"],
        model: "3RAS1098Z",
        vendor: "Third Reality",
        description: "Smart Alarm Siren",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("3rSirenSpecialcluster", {
                name: "3rSirenSpecialcluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    sirenWaitSeconds: {name: "sirenWaitSeconds", ID: 0x0080, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.iasZoneAlarm({
                zoneType: "generic",
                zoneAttributes: ["alarm_1"],
            }),
            m.iasWarning(),
            m.numeric({
                name: "song",
                unit: "",
                valueMin: 0,
                valueMax: 100,
                cluster: "genMultistateValue",
                attribute: "presentValue",
                description: "Set the song",
                access: "ALL",
            }),
            m.numeric<"3rSirenSpecialcluster", ThirdSirenSpecialCluster>({
                name: "wait_siren_seconds",
                unit: "seconds",
                valueMin: 0,
                valueMax: 255,
                cluster: "3rSirenSpecialcluster",
                attribute: "sirenWaitSeconds",
                description: "Set the wait time",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RSPE01044BZ"],
        model: "3RSPE01044BZ",
        vendor: "Third Reality",
        description: "Zigbee / BLE smart plug with power",
        fromZigbee: [fz.on_off, fz.electrical_measurement, fz.metering, fz.power_on_behavior],
        toZigbee: [tz.on_off, tz.power_on_behavior],
        ota: true,
        exposes: [e.switch(), e.power_on_behavior(), e.ac_frequency(), e.power(), e.power_factor(), e.energy(), e.current(), e.voltage()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "haElectricalMeasurement", "seMetering"]);
            await endpoint.read("haElectricalMeasurement", ["acPowerMultiplier", "acPowerDivisor"]);
            await reporting.onOff(endpoint);
            await reporting.activePower(endpoint, {change: 10});
            await reporting.rmsCurrent(endpoint, {change: 50});
            await reporting.rmsVoltage(endpoint, {change: 5});
            await reporting.readMeteringMultiplierDivisor(endpoint);
            endpoint.saveClusterAttributeKeyValue("seMetering", {divisor: 3600000, multiplier: 1});
            endpoint.saveClusterAttributeKeyValue("haElectricalMeasurement", {
                acVoltageMultiplier: 1,
                acVoltageDivisor: 10,
                acCurrentMultiplier: 1,
                acCurrentDivisor: 1000,
                acPowerMultiplier: 1,
                acPowerDivisor: 10,
            });
            device.save();
        },
        extend: [
            m.deviceAddCustomCluster("3rPlugE2Specialcluster", {
                name: "3rPlugE2Specialcluster",
                ID: 0xff03,
                manufacturerCode: 0x1233,
                attributes: {
                    resetTotalEnergy: {name: "resetTotalEnergy", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    countdownToTurnOff: {name: "countdownToTurnOff", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    countdownToTurnOn: {name: "countdownToTurnOn", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    allowBind: {name: "allowBind", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    ledBrightness: {name: "ledBrightness", ID: 0x0010, type: Zcl.DataType.UINT8, write: true, max: 0x64},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"3rPlugE2Specialcluster", ThirdPlug>({
                name: "led_brightness",
                unit: "%",
                valueMin: 0,
                valueMax: 100,
                cluster: "3rPlugE2Specialcluster",
                attribute: "ledBrightness",
                description: "Set the brightness of LED",
                access: "ALL",
            }),
            m.enumLookup<"3rPlugE2Specialcluster", ThirdPlug>({
                name: "reset_total_energy",
                lookup: {Reset: 1},
                cluster: "3rPlugE2Specialcluster",
                attribute: "resetTotalEnergy",
                description: "Reset the sum of consumed energy",
                access: "ALL",
            }),
            m.numeric<"3rPlugE2Specialcluster", ThirdPlug>({
                name: "countdown_to_turn_off",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                cluster: "3rPlugE2Specialcluster",
                attribute: "countdownToTurnOff",
                description: "(ON-OFF)",
                access: "ALL",
            }),
            m.numeric<"3rPlugE2Specialcluster", ThirdPlug>({
                name: "countdown_to_turn_on",
                unit: "s",
                valueMin: 0,
                valueMax: 65535,
                cluster: "3rPlugE2Specialcluster",
                attribute: "countdownToTurnOn",
                description: "(OFF-ON)",
                access: "ALL",
            }),
        ],
    },
    {
        zigbeeModel: ["3RAP0149BZ"],
        model: "3RAP0149BZ",
        version: "0.0.1",
        vendor: "Third Reality",
        description: "Smart Filter Sensor",
        extend: [
            m.battery(),
            m.numeric({
                name: "dirty_level",
                unit: "%",
                cluster: "genAnalogInput",
                attribute: "presentValue",
                description: "Measure dirty level",
                access: "STATE_GET",
            }),
            conditionalPressure(),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RPS01083Z"],
        model: "3RPS01083Z",
        vendor: "Third Reality",
        description: "Smart presence sensor R2",
        extend: [
            m.battery(),
            m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1"]}),
            m.deviceAddCustomCluster("3r24gRadarcluster", {
                name: "3r24gRadarcluster",
                ID: 0xff01,
                manufacturerCode: 0x1407,
                attributes: {
                    sensorSensitive: {name: "sensorSensitive", ID: 0x0060, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    sensorCalibration: {name: "sensorCalibration", ID: 0x0003, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.enumLookup<"3r24gRadarcluster", Third24gRadar>({
                name: "sensor_calibration",
                lookup: {Press: 1},
                cluster: "3r24gRadarcluster",
                attribute: "sensorCalibration",
                description: "sensor calibration",
                access: "ALL",
            }),
            m.numeric<"3r24gRadarcluster", Third24gRadar>({
                name: "sensor_sensitivity",
                valueMin: 1,
                valueMax: 5,
                cluster: "3r24gRadarcluster",
                attribute: "sensorSensitive",
                description: "sensor sensitive",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RFS1108Z"],
        model: "3RFS1108Z",
        vendor: "Third Reality",
        description: "Smart Stove Sensor SZ20",
        extend: [
            m.battery(),
            m.identify(),
            m.temperature(),
            m.occupancy(),
            m.iasZoneAlarm({
                zoneType: "generic",
                zoneAttributes: ["alarm_1"],
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["3RKS030Z"],
        model: "3RKS030Z",
        vendor: "Third Reality",
        description: "Smart Scale",
        ota: true,
        fromZigbee: [fzLocal.scale_weight],
        toZigbee: [
            {
                key: ["reset_button"],
                convertSet: async (entity, key, value, meta) => {
                    const endpoint = meta.device.getEndpoint(1);
                    await endpoint.command("3rScaleSensorcluster", "reset", {} as unknown as never, {});
                    return {state: {[key]: "RESET_INITIATED"}};
                },
            },
            {
                key: ["start_report_button"],
                convertSet: async (entity, key, value, meta) => {
                    const endpoint = meta.device.getEndpoint(1);
                    await endpoint.command("3rScaleSensorcluster", "startReport", {} as unknown as never, {});
                    return {state: {[key]: "START_REPORT_INITIATED"}};
                },
            },
            {
                key: ["stop_report_button"],
                convertSet: async (entity, key, value, meta) => {
                    const endpoint = meta.device.getEndpoint(1);
                    await endpoint.command("3rScaleSensorcluster", "stopReport", {} as unknown as never, {});
                    return {state: {[key]: "STOP_REPORT_INITIATED"}};
                },
            },
            {
                key: ["set_weight_button"],
                convertSet: async (entity, key, value, meta) => {
                    const endpoint = meta.device.getEndpoint(1);
                    const uint = Number(value);
                    await endpoint.command("3rScaleSensorcluster", "setWeight", {uint} as unknown as never, {});
                    return {state: {[key]: "SET_WEIGHT_INITIATED"}};
                },
            },
            {
                key: ["convert_gram_to_pound_ounce"],
                convertSet: async (entity, key, value, meta) => {
                    const endpoint = meta.device.getEndpoint(1);
                    await endpoint.command("3rScaleSensorcluster", "convertGramToPoundOunce", {} as unknown as never, {});
                    return {state: {[key]: "CONVERT_INITIATED"}};
                },
            },
        ],
        exposes: [
            e.numeric("weight", ea.STATE).withUnit("g").withDescription("Current weight (gram)"),
            e.text("weight_pound_ounce", ea.STATE).withDescription("Weight (pound + ounce)"),
            e.enum("reset_button", ea.SET, ["RESET"]).withDescription("Reset weight (tare)"),
            e.enum("start_report_button", ea.SET, ["START"]).withDescription("Start auto weight reporting"),
            e.enum("stop_report_button", ea.SET, ["STOP"]).withDescription("Stop auto weight reporting"),
            e.text("set_weight_button", ea.SET).withDescription("Manually set weight (input number, unit: gram)"),
            e.enum("convert_gram_to_pound_ounce", ea.SET, ["CONVERT"]).withDescription("Manually trigger gram to pound/ounce conversion"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["3rScaleSensorcluster"]);
            await endpoint.configureReporting("3rScaleSensorcluster", [
                {
                    attribute: {ID: 0x0001, type: Zcl.DataType.INT16},
                    minimumReportInterval: 0,
                    maximumReportInterval: 3600,
                    reportableChange: 1,
                },
            ]);
        },
        extend: [
            m.battery(),
            m.deviceAddCustomCluster("3rScaleSensorcluster", {
                name: "3rScaleSensorcluster",
                ID: 0xff0c,
                attributes: {
                    readWeight: {name: "readWeight", ID: 0x0001, type: Zcl.DataType.INT16},
                    attr2: {name: "attr2", ID: 0x0002, type: Zcl.DataType.INT16},
                    attr3: {name: "attr3", ID: 0x0003, type: Zcl.DataType.UINT8},
                    attr4: {name: "attr4", ID: 0x0004, type: Zcl.DataType.UINT8},
                    attr5: {name: "attr5", ID: 0x0005, type: Zcl.DataType.INT16},
                },
                commands: {
                    reset: {name: "reset", ID: 0x00, parameters: []},
                    startReport: {name: "startReport", ID: 0x01, parameters: []},
                    stopReport: {name: "stopReport", ID: 0x02, parameters: []},
                    setWeight: {name: "setWeight", ID: 0x03, parameters: [{name: "uint", type: Zcl.DataType.UINT8}]},
                    convertGramToPoundOunce: {name: "convertGramToPoundOunce", ID: 0x04, parameters: []},
                },
                commandsResponse: {},
            }),
        ],
        meta: {
            disableActionGroup: true,
        },
    },
    {
        zigbeeModel: ["3RAK1099Z"],
        model: "3RAK1099Z",
        vendor: "Third Reality, Inc",
        description: "Smart Security Keypad",
        ota: true,
        fromZigbee: [fzLocal.thirdreality_keypad, fz.battery],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["ssIasAce"]);
            await reporting.batteryPercentageRemaining(endpoint);
        },
        exposes: [e.text("arm_action", ea.STATE).withDescription("Current Arm Action"), e.battery()],
    },
];
