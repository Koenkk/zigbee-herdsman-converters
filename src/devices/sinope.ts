import {Zcl} from "zigbee-herdsman";
import type {ZclArray} from "zigbee-herdsman/dist/zspec/zcl/definition/tstype";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as constants from "../lib/constants";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Fz, KeyValue, KeyValueAny, Tz} from "../lib/types";
import * as utils from "../lib/utils";
import {precisionRound} from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

const manuSinope = {manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES};

interface ManuSpecificSinope {
    attributes: {
        /** ID=0x0002 | type=ENUM8 | write=true | max=255 */
        keypadLockout: number;
        /** ID=0x0004 | type=CHAR_STR | write=true */
        firmwareVersion: string;
        /** ID=0x0010 | type=INT16 | write=true | max=65535 */
        outdoorTempToDisplay: number;
        /** ID=0x0011 | type=UINT16 | write=true | max=65535 */
        outdoorTempToDisplayTimeout: number;
        /** ID=0x0012 | type=ENUM8 | write=true | max=255 */
        secondScreenBehavior: number;
        /** ID=0x0020 | type=UINT32 | write=true | max=4294967295 */
        currentTimeToDisplay: number;
        /** ID=0x0052 | type=UINT8 | write=true | max=255 */
        ledIntensityOn: number;
        /** ID=0x0053 | type=UINT8 | write=true | max=255 */
        ledIntensityOff: number;
        /** ID=0x0050 | type=UINT24 | write=true | max=16777215 */
        ledColorOn: number;
        /** ID=0x0051 | type=UINT24 | write=true | max=16777215 */
        ledColorOff: number;
        /** ID=0x0052 | type=UINT8 | write=true | max=255 */
        onLedIntensity: number;
        /** ID=0x0053 | type=UINT8 | write=true | max=255 */
        offLedIntensity: number;
        /** ID=0x0054 | type=ENUM8 | write=true | max=255 */
        actionReport: number;
        /** ID=0x0055 | type=UINT16 | write=true | max=65535 */
        minimumBrightness: number;
        /** ID=0x0060 | type=UINT16 | write=true | max=65535 */
        connectedLoadRM: number;
        /** ID=0x0070 | type=BITMAP8 | write=true */
        currentLoad: number;
        /** ID=0x0071 | type=INT8 | write=true | min=-128 | max=127 | default=-128 */
        ecoMode: number;
        /** ID=0x0072 | type=UINT8 | write=true | max=255 | default=255 */
        ecoMode1: number;
        /** ID=0x0073 | type=UINT8 | write=true | max=255 | default=255 */
        ecoMode2: number;
        /** ID=0x0075 | type=BITMAP32 | write=true | max=4294967295 */
        unknown: number;
        /** ID=0x0076 | type=UINT8 | write=true | max=255 */
        drConfigWaterTempMin: number;
        /** ID=0x0077 | type=UINT8 | write=true | max=255 | default=2 */
        drConfigWaterTempTime: number;
        /** ID=0x0078 | type=UINT16 | write=true | max=65535 */
        drWTTimeOn: number;
        /** ID=0x0080 | type=UINT32 | max=4294967295 */
        unknown1: number;
        /** ID=0x00a0 | type=UINT32 | write=true | max=4294967295 */
        dimmerTimmer: number;
        /** ID=0x0100 | type=UINT8 | max=255 */
        unknown2: number;
        /** ID=0x0105 | type=ENUM8 | write=true | max=255 */
        floorControlMode: number;
        /** ID=0x0106 | type=ENUM8 | write=true | max=255 */
        auxOutputMode: number;
        /** ID=0x0107 | type=INT16 | write=true | max=65535 */
        floorTemperature: number;
        /** ID=0x0108 | type=INT16 | write=true | max=65535 */
        ambiantMaxHeatSetpointLimit: number;
        /** ID=0x0109 | type=INT16 | write=true | max=65535 */
        floorMinHeatSetpointLimit: number;
        /** ID=0x010a | type=INT16 | write=true | max=65535 */
        floorMaxHeatSetpointLimit: number;
        /** ID=0x010b | type=ENUM8 | write=true | max=255 */
        temperatureSensor: number;
        /** ID=0x010c | type=ENUM8 | write=true | max=255 */
        floorLimitStatus: number;
        /** ID=0x010d | type=INT16 | write=true | max=65535 */
        roomTemperature: number;
        /** ID=0x0114 | type=ENUM8 | write=true | max=255 */
        timeFormatToDisplay: number;
        /** ID=0x0115 | type=ENUM8 | write=true | max=255 */
        // biome-ignore lint/style/useNamingConvention: Zigbee cluster property name
        GFCiStatus: number;
        /** ID=0x0118 | type=UINT16 | write=true | max=255 */
        auxConnectedLoad: number;
        /** ID=0x0119 | type=UINT16 | write=true | max=65535 */
        connectedLoad: number;
        /** ID=0x0128 | type=UINT8 | write=true | max=255 */
        pumpProtection: number;
        /** ID=0x012a | type=ENUM8 | write=true | max=255 | default=60 */
        unknown3: number;
        /** ID=0x012b | type=INT16 | write=true | max=65535 */
        currentSetpoint: number;
        /** ID=0x012d | type=INT16 | write=true | min=-32768 | max=32767 */
        reportLocalTemperature: number;
        /** ID=0x0134 | type=INT16 | write=true | min=-32768 | max=32767 */
        balancePoint: number;
        /** ID=0x0139 | type=INT16 | write=true | min=-32768 | max=32767 */
        heatLockoutTemperature: number;
        /** ID=0x013a | type=INT16 | write=true | min=-32768 | max=32767 */
        coolLockoutTemperature: number;
        /** ID=0x0240 | type=ARRAY | write=true */
        flowMeterConfig: ZclArray | unknown[];
        /** ID=0x0262 | type=ENUM8 | write=true | max=255 */
        swingMode: number;
        /** ID=0x0263 | type=ENUM8 | write=true | max=255 */
        swingModeHorizontal: number;
        /** ID=0x0265 | type=ENUM8 | write=true | max=255 */
        displayLed: number;
        /** ID=0x0266 | type=ENUM8 | write=true | max=255 */
        soundConfig: number;
        /** ID=0x0283 | type=UINT8 | write=true | max=255 */
        coldLoadPickupStatus: number;
    };
    commands: never;
    commandResponses: never;
}

interface SinopeHvacThermostat {
    attributes: {
        /** ID=0x0400 | type=ENUM8 | manufacturerCode=SINOPE_TECHNOLOGIES(0x119c) | write=true | max=255 */
        sinopeOccupancy?: number;
        /** ID=0x0401 | type=UINT16 | manufacturerCode=SINOPE_TECHNOLOGIES(0x119c) | write=true | max=65535 */
        sinopeMainCycleOutput?: number;
        /** ID=0x0402 | type=ENUM8 | manufacturerCode=SINOPE_TECHNOLOGIES(0x119c) | write=true | max=255 */
        sinopeBacklight?: number;
        /** ID=0x0404 | type=UINT16 | manufacturerCode=SINOPE_TECHNOLOGIES(0x119c) | write=true | max=65535 */
        sinopeAuxCycleOutput?: number;
    };
    commands: never;
    commandResponses: never;
}

const sinopeExtend = {
    addManuSpecificSinopeCluster: () =>
        m.deviceAddCustomCluster("manuSpecificSinope", {
            name: "manuSpecificSinope",
            ID: 0xff01,
            manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES,
            attributes: {
                // attribute ID :1's readable
                keypadLockout: {name: "keypadLockout", ID: 0x0002, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                // 'firmware number': {ID: 3, type: Zcl.DataType.UNKNOWN}, write: true,
                firmwareVersion: {name: "firmwareVersion", ID: 0x0004, type: Zcl.DataType.CHAR_STR, write: true},
                outdoorTempToDisplay: {name: "outdoorTempToDisplay", ID: 0x0010, type: Zcl.DataType.INT16, write: true, max: 0xffff},
                outdoorTempToDisplayTimeout: {name: "outdoorTempToDisplayTimeout", ID: 0x0011, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                secondScreenBehavior: {name: "secondScreenBehavior", ID: 0x0012, type: Zcl.DataType.ENUM8, write: true, max: 0xff}, // auto:0,setpoint:1,outside:2
                currentTimeToDisplay: {name: "currentTimeToDisplay", ID: 0x0020, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                ledIntensityOn: {name: "ledIntensityOn", ID: 0x0052, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                ledIntensityOff: {name: "ledIntensityOff", ID: 0x0053, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                ledColorOn: {name: "ledColorOn", ID: 0x0050, type: Zcl.DataType.UINT24, write: true, max: 0xffffff}, // inversed hex BBGGRR
                ledColorOff: {name: "ledColorOff", ID: 0x0051, type: Zcl.DataType.UINT24, write: true, max: 0xffffff},
                onLedIntensity: {name: "onLedIntensity", ID: 0x0052, type: Zcl.DataType.UINT8, write: true, max: 0xff}, // percent
                offLedIntensity: {name: "offLedIntensity", ID: 0x0053, type: Zcl.DataType.UINT8, write: true, max: 0xff}, // percent
                actionReport: {name: "actionReport", ID: 0x0054, type: Zcl.DataType.ENUM8, write: true, max: 0xff}, // singleTapUp: 1,2, doubleTapUp: 1,4, singleTapDown: 17,18, doubleTapDown: 17,20
                minimumBrightness: {name: "minimumBrightness", ID: 0x0055, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                connectedLoadRM: {name: "connectedLoadRM", ID: 0x0060, type: Zcl.DataType.UINT16, write: true, max: 0xffff}, // unit watt/hr for Calypso RM3500 & Load Controller RM3250
                currentLoad: {name: "currentLoad", ID: 0x0070, type: Zcl.DataType.BITMAP8, write: true}, // related to ecoMode(s)
                ecoMode: {name: "ecoMode", ID: 0x0071, type: Zcl.DataType.INT8, write: true, min: -128, max: 127, default: -128}, // -100-0-100%
                ecoMode1: {name: "ecoMode1", ID: 0x0072, type: Zcl.DataType.UINT8, write: true, max: 0xff, default: 0xff}, // 0-99
                ecoMode2: {name: "ecoMode2", ID: 0x0073, type: Zcl.DataType.UINT8, write: true, max: 0xff, default: 0xff}, // 0-100
                unknown: {name: "unknown", ID: 0x0075, type: Zcl.DataType.BITMAP32, write: true, max: 0xffffffff}, // RW *testing*
                drConfigWaterTempMin: {name: "drConfigWaterTempMin", ID: 0x0076, type: Zcl.DataType.UINT8, write: true, max: 0xff}, // value 45 or 0
                drConfigWaterTempTime: {name: "drConfigWaterTempTime", ID: 0x0077, type: Zcl.DataType.UINT8, write: true, max: 0xff, default: 2}, // default 2
                drWTTimeOn: {name: "drWTTimeOn", ID: 0x0078, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                unknown1: {name: "unknown1", ID: 0x0080, type: Zcl.DataType.UINT32, max: 0xffffffff}, // readOnly stringNumber *testing*
                dimmerTimmer: {name: "dimmerTimmer", ID: 0x00a0, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                unknown2: {name: "unknown2", ID: 0x0100, type: Zcl.DataType.UINT8, max: 0xff}, // readOnly *testing*
                floorControlMode: {name: "floorControlMode", ID: 0x0105, type: Zcl.DataType.ENUM8, write: true, max: 0xff}, // airFloorMode
                auxOutputMode: {name: "auxOutputMode", ID: 0x0106, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                floorTemperature: {name: "floorTemperature", ID: 0x0107, type: Zcl.DataType.INT16, write: true, max: 0xffff},
                ambiantMaxHeatSetpointLimit: {name: "ambiantMaxHeatSetpointLimit", ID: 0x0108, type: Zcl.DataType.INT16, write: true, max: 0xffff},
                floorMinHeatSetpointLimit: {name: "floorMinHeatSetpointLimit", ID: 0x0109, type: Zcl.DataType.INT16, write: true, max: 0xffff},
                floorMaxHeatSetpointLimit: {name: "floorMaxHeatSetpointLimit", ID: 0x010a, type: Zcl.DataType.INT16, write: true, max: 0xffff},
                temperatureSensor: {name: "temperatureSensor", ID: 0x010b, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                floorLimitStatus: {name: "floorLimitStatus", ID: 0x010c, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                roomTemperature: {name: "roomTemperature", ID: 0x010d, type: Zcl.DataType.INT16, write: true, max: 0xffff},
                timeFormatToDisplay: {name: "timeFormatToDisplay", ID: 0x0114, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                GFCiStatus: {name: "GFCiStatus", ID: 0x0115, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                auxConnectedLoad: {name: "auxConnectedLoad", ID: 0x0118, type: Zcl.DataType.UINT16, write: true, max: 0xff},
                connectedLoad: {name: "connectedLoad", ID: 0x0119, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                pumpProtection: {name: "pumpProtection", ID: 0x0128, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                unknown3: {name: "unknown3", ID: 0x012a, type: Zcl.DataType.ENUM8, write: true, max: 0xff, default: 60}, // RW 5,10,15,20,30,60 *testing*
                currentSetpoint: {name: "currentSetpoint", ID: 0x012b, type: Zcl.DataType.INT16, write: true, max: 0xffff}, // W:to ocuppiedHeatSetpoint, R:depends of sinopeOccupancy
                // attribute ID: 300's readable, returns a buffer
                reportLocalTemperature: {name: "reportLocalTemperature", ID: 0x012d, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                balancePoint: {name: "balancePoint", ID: 0x0134, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                heatLockoutTemperature: {name: "heatLockoutTemperature", ID: 0x0139, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                coolLockoutTemperature: {name: "coolLockoutTemperature", ID: 0x013a, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                // attribute ID: 512's readable
                flowMeterConfig: {name: "flowMeterConfig", ID: 0x0240, type: Zcl.DataType.ARRAY, write: true},
                swingMode: {name: "swingMode", ID: 0x0262, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                swingModeHorizontal: {name: "swingModeHorizontal", ID: 0x0263, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                displayLed: {name: "displayLed", ID: 0x0265, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                soundConfig: {name: "soundConfig", ID: 0x0266, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                coldLoadPickupStatus: {name: "coldLoadPickupStatus", ID: 0x0283, type: Zcl.DataType.UINT8, write: true, max: 0xff},
            },
            commands: {},
            commandsResponse: {},
        }),
    addSinopeHvacThermostatCluster: () =>
        m.deviceAddCustomCluster("hvacThermostat", {
            name: "hvacThermostat",
            ID: Zcl.Clusters.hvacThermostat.ID,
            attributes: {
                sinopeOccupancy: {
                    name: "sinopeOccupancy",
                    ID: 0x0400,
                    type: Zcl.DataType.ENUM8,
                    manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES,
                    write: true,
                    max: 0xff,
                },
                sinopeMainCycleOutput: {
                    name: "sinopeMainCycleOutput",
                    ID: 0x0401,
                    type: Zcl.DataType.UINT16,
                    manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES,
                    write: true,
                    max: 0xffff,
                },
                sinopeBacklight: {
                    name: "sinopeBacklight",
                    ID: 0x0402,
                    type: Zcl.DataType.ENUM8,
                    manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES,
                    write: true,
                    max: 0xff,
                },
                sinopeAuxCycleOutput: {
                    name: "sinopeAuxCycleOutput",
                    ID: 0x0404,
                    type: Zcl.DataType.UINT16,
                    manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES,
                    write: true,
                    max: 0xffff,
                },
            },
            commands: {},
            commandsResponse: {},
        }),
};

const fzLocal = {
    ias_water_leak_alarm: {
        // RM3500ZB specific
        cluster: "ssIasZone",
        type: ["commandStatusChangeNotification", "attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const zoneStatus = "zonestatus" in msg.data ? msg.data.zonestatus : msg.data.zoneStatus;
            return {
                water_leak: (zoneStatus & 1) > 0,
                tamper: (zoneStatus & (1 << 2)) > 0,
            };
        },
    } satisfies Fz.Converter<"ssIasZone", undefined, ["commandStatusChangeNotification", "attributeReport", "readResponse"]>,
    thermostat: {
        cluster: "hvacThermostat",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            // @ts-expect-error ignore
            delete msg.running_state;
            const result: KeyValue = {};
            const occupancyLookup = {0: "unoccupied", 1: "occupied"};
            const cycleOutputLookup = {15: "15_sec", 300: "5_min", 600: "10_min", 900: "15_min", 1200: "20_min", 1800: "30_min", 65535: "off"};

            if (msg.data["1024"] !== undefined) {
                result.thermostat_occupancy = utils.getFromLookup(msg.data["1024"], occupancyLookup);
            }
            if (msg.data.sinopeOccupancy !== undefined) {
                result.thermostat_occupancy = utils.getFromLookup(msg.data.sinopeOccupancy, occupancyLookup);
            }
            if (msg.data["1025"] !== undefined) {
                result.main_cycle_output = utils.getFromLookup(msg.data["1025"], cycleOutputLookup);
            }
            if (msg.data.sinopeMainCycleOutput !== undefined) {
                result.main_cycle_output = utils.getFromLookup(msg.data.sinopeMainCycleOutput, cycleOutputLookup);
            }
            if (msg.data["1026"] !== undefined) {
                const lookup = utils.getMetaValue(msg.endpoint, model, "sinopeAlternateBacklightAutoDim", "allEqual", false)
                    ? {0: "on_demand", 1: "off", 2: "sensing"}
                    : {0: "on_demand", 1: "sensing", 2: "off"};
                result.backlight_auto_dim = utils.getFromLookup(msg.data["1026"], lookup);
            }
            if (msg.data.sinopeBacklight !== undefined) {
                const lookup = utils.getMetaValue(msg.endpoint, model, "sinopeAlternateBacklightAutoDim", "allEqual", false)
                    ? {0: "on_demand", 1: "off", 2: "sensing"}
                    : {0: "on_demand", 1: "sensing", 2: "off"};
                result.backlight_auto_dim = utils.getFromLookup(msg.data.sinopeBacklight, lookup);
            }
            if (msg.data["1028"] !== undefined) {
                result.aux_cycle_output = utils.getFromLookup(msg.data["1028"], cycleOutputLookup);
            }
            if (msg.data.localTemp !== undefined) {
                result.local_temperature = precisionRound(msg.data.localTemp, 2) / 100;

                if (model.model === "TH1300ZB" || model.model === "TH1400ZB") {
                    // floorTemperature and roomTemperature do not support configureReporting;
                    // piggyback on local_temperature reports to keep values in sync.
                    msg.endpoint
                        .read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["floorTemperature", "roomTemperature"], manuSinope)
                        .catch((e: unknown) => logger.debug(`${model.model}: failed to read floor/room temperature: ${e}`, "sinope"));
                }
            }
            if (msg.data.localTemperatureCalibration !== undefined) {
                result.local_temperature_calibration = precisionRound(msg.data.localTemperatureCalibration, 2) / 10;
            }
            if (msg.data.outdoorTemp !== undefined) {
                result.outdoor_temperature = precisionRound(msg.data.outdoorTemp, 2) / 100;
            }
            if (msg.data.occupiedHeatingSetpoint !== undefined) {
                result.occupied_heating_setpoint = precisionRound(msg.data.occupiedHeatingSetpoint, 2) / 100;
            }
            if (msg.data.unoccupiedHeatingSetpoint !== undefined) {
                result.unoccupied_heating_setpoint = precisionRound(msg.data.unoccupiedHeatingSetpoint, 2) / 100;
            }
            if (msg.data.occupiedCoolingSetpoint !== undefined) {
                result.occupied_cooling_setpoint = precisionRound(msg.data.occupiedCoolingSetpoint, 2) / 100;
            }
            if (msg.data.unoccupiedCoolingSetpoint !== undefined) {
                result.unoccupied_cooling_setpoint = precisionRound(msg.data.unoccupiedCoolingSetpoint, 2) / 100;
            }
            if (msg.data.ctrlSeqeOfOper !== undefined) {
                result.control_sequence_of_operation = utils.getFromLookup(msg.data.ctrlSeqeOfOper, constants.thermostatControlSequenceOfOperations);
            }
            if (msg.data.systemMode !== undefined) {
                result.system_mode = utils.getFromLookup(msg.data.systemMode, constants.thermostatSystemModes);
            }
            if (msg.data.pIHeatingDemand !== undefined) {
                result.pi_heating_demand = precisionRound(msg.data.pIHeatingDemand, 0);
            }
            if (msg.data.minHeatSetpointLimit !== undefined) {
                result.min_heat_setpoint_limit = precisionRound(msg.data.minHeatSetpointLimit, 2) / 100;
            }
            if (msg.data.maxHeatSetpointLimit !== undefined) {
                result.max_heat_setpoint_limit = precisionRound(msg.data.maxHeatSetpointLimit, 2) / 100;
            }
            if (msg.data.absMinHeatSetpointLimit !== undefined) {
                result.abs_min_heat_setpoint_limit = precisionRound(msg.data.absMinHeatSetpointLimit, 2) / 100;
            }
            if (msg.data.absMaxHeatSetpointLimit !== undefined) {
                result.abs_max_heat_setpoint_limit = precisionRound(msg.data.absMaxHeatSetpointLimit, 2) / 100;
            }
            if (msg.data.pIHeatingDemand !== undefined) {
                result.running_state = msg.data.pIHeatingDemand >= 10 ? "heat" : "idle";
            }
            return result;
        },
    } satisfies Fz.Converter<"hvacThermostat", SinopeHvacThermostat, ["attributeReport", "readResponse"]>,
    ouellet_electrical_measurement: {
        cluster: "haElectricalMeasurement",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            const voltage = Number(msg.data.rmsVoltage ?? msg.endpoint.getClusterAttributeValue("haElectricalMeasurement", "rmsVoltage"));
            const rawCurrent = Number(msg.data.rmsCurrent ?? msg.endpoint.getClusterAttributeValue("haElectricalMeasurement", "rmsCurrent"));
            const demand = Number(msg.endpoint.getClusterAttributeValue("hvacThermostat", "pIHeatingDemand"));

            if (Number.isFinite(voltage) && voltage > 0) {
                result.voltage = precisionRound(voltage, 1);
            }

            if (Number.isFinite(rawCurrent) && rawCurrent >= 0) {
                const current = Number.isFinite(demand) && demand === 0 ? 0 : rawCurrent / 100;
                result.current = precisionRound(current, 2);

                if (Number.isFinite(voltage) && voltage > 0) {
                    result.power = Math.round(voltage * current);
                }
            }

            return result;
        },
    } satisfies Fz.Converter<"haElectricalMeasurement", undefined, ["attributeReport", "readResponse"]>,
    ouellet_heating_demand: {
        cluster: "hvacThermostat",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.pIHeatingDemand === undefined) {
                return {};
            }

            const result: KeyValue = {
                running_state: msg.data.pIHeatingDemand >= 10 ? "heat" : "idle",
            };
            const voltage = Number(msg.endpoint.getClusterAttributeValue("haElectricalMeasurement", "rmsVoltage"));
            const rawCurrent = Number(msg.endpoint.getClusterAttributeValue("haElectricalMeasurement", "rmsCurrent"));

            if (Number.isFinite(rawCurrent) && rawCurrent >= 0) {
                const current = msg.data.pIHeatingDemand === 0 ? 0 : rawCurrent / 100;
                result.current = precisionRound(current, 2);

                if (Number.isFinite(voltage) && voltage > 0) {
                    result.power = Math.round(voltage * current);
                }
            }

            return result;
        },
    } satisfies Fz.Converter<"hvacThermostat", undefined, ["attributeReport", "readResponse"]>,
    tank_level: {
        cluster: "genAnalogInput",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            if (msg.data.presentValue !== undefined) {
                let x = msg.data.presentValue;
                if (x === -1) {
                    result.tank_level = 0;
                } else {
                    const xMin = 110;
                    const xMax = 406;
                    const delta = 46;
                    if (delta <= x && x <= 70) {
                        x = delta;
                    }
                    if (0 <= x && x <= delta) {
                        x = x + 360;
                    }
                    const y = (x - xMin) / (xMax - xMin);
                    const lowerLimit = 10;
                    const upperLimit = 80;
                    const valueRange = upperLimit - lowerLimit;
                    const pct = y * valueRange + lowerLimit;

                    result.tank_level = utils.precisionRound(pct, 2);
                }
            }
            return result;
        },
    } satisfies Fz.Converter<"genAnalogInput", undefined, ["attributeReport", "readResponse"]>,
    sinope: {
        cluster: "manuSpecificSinope",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            if (msg.data.GFCiStatus !== undefined) {
                const lookup = {0: "off", 1: "on"};
                result.gfci_status = utils.getFromLookup(msg.data.GFCiStatus, lookup);
            }
            if (msg.data.floorLimitStatus !== undefined) {
                const lookup = {0: "off", 1: "on"};
                result.floor_limit_status = utils.getFromLookup(msg.data.floorLimitStatus, lookup);
            }
            if (msg.data.secondScreenBehavior !== undefined) {
                const lookup = {0: "auto", 1: "setpoint", 2: "outdoor temp"};
                result.second_display_mode = utils.getFromLookup(msg.data.secondScreenBehavior, lookup);
            }
            if (msg.data.outdoorTempToDisplayTimeout !== undefined) {
                result.outdoor_temperature_timeout = msg.data.outdoorTempToDisplayTimeout;
                // DEPRECATED: Use Second Display Mode or control via set outdoorTempToDisplayTimeout
                result.enable_outdoor_temperature = msg.data.outdoorTempToDisplayTimeout === 12 ? "OFF" : "ON";
            }
            if (msg.data.outdoorTempToDisplay !== undefined) {
                result.thermostat_outdoor_temperature = precisionRound(msg.data.outdoorTempToDisplay, 2) / 100;
            }
            if (msg.data.currentTimeToDisplay !== undefined) {
                result.current_time_to_display = msg.data.currentTimeToDisplay;
            }
            if (msg.data.floorControlMode !== undefined) {
                const lookup = {1: "ambiant", 2: "floor"};
                result.floor_control_mode = utils.getFromLookup(msg.data.floorControlMode, lookup);
            }
            if (msg.data.ambiantMaxHeatSetpointLimit !== undefined) {
                result.ambiant_max_heat_setpoint = msg.data.ambiantMaxHeatSetpointLimit / 100.0;
                if (result.ambiant_max_heat_setpoint === -327.68) {
                    result.ambiant_max_heat_setpoint = "off";
                }
            }
            if (msg.data.floorMinHeatSetpointLimit !== undefined) {
                result.floor_min_heat_setpoint = msg.data.floorMinHeatSetpointLimit / 100.0;
                if (result.floor_min_heat_setpoint === -327.68) {
                    result.floor_min_heat_setpoint = "off";
                }
            }
            if (msg.data.floorMaxHeatSetpointLimit !== undefined) {
                result.floor_max_heat_setpoint = msg.data.floorMaxHeatSetpointLimit / 100.0;
                if (result.floor_max_heat_setpoint === -327.68) {
                    result.floor_max_heat_setpoint = "off";
                }
            }
            if (msg.data.temperatureSensor !== undefined) {
                const lookup = {0: "10k", 1: "12k"};
                result.floor_temperature_sensor = utils.getFromLookup(msg.data.temperatureSensor, lookup);
            }
            if (msg.data.floorTemperature !== undefined) {
                result.floor_temperature = precisionRound(msg.data.floorTemperature, 2) / 100;
            }
            if (msg.data.roomTemperature !== undefined) {
                result.room_temperature = precisionRound(msg.data.roomTemperature, 2) / 100;
            }
            if (msg.data.timeFormatToDisplay !== undefined) {
                const lookup = {0: "24h", 1: "12h"};
                result.time_format = utils.getFromLookup(msg.data.timeFormatToDisplay, lookup);
            }
            if (msg.data.connectedLoad !== undefined) {
                result.connected_load = msg.data.connectedLoad;
            }
            if (msg.data.auxConnectedLoad !== undefined) {
                result.aux_connected_load = msg.data.auxConnectedLoad;
                if (result.aux_connected_load === 65535) {
                    result.aux_connected_load = "disabled";
                }
            }
            if (msg.data.pumpProtection !== undefined) {
                result.pump_protection = msg.data.pumpProtection === 1 ? "ON" : "OFF";
            }
            if (msg.data.dimmerTimmer !== undefined) {
                result.timer_seconds = msg.data.dimmerTimmer;
            }
            if (msg.data.ledIntensityOn !== undefined) {
                result.led_intensity_on = msg.data.ledIntensityOn;
            }
            if (msg.data.ledIntensityOff !== undefined) {
                result.led_intensity_off = msg.data.ledIntensityOff;
            }
            if (msg.data.minimumBrightness !== undefined) {
                result.minimum_brightness = msg.data.minimumBrightness;
            }
            if (msg.data.actionReport !== undefined) {
                const lookup = {
                    1: "up_clickdown",
                    2: "up_single",
                    3: "up_hold",
                    4: "up_double",
                    17: "down_clickdown",
                    18: "down_single",
                    19: "down_hold",
                    20: "down_double",
                };
                result.action = utils.getFromLookup(msg.data.actionReport, lookup);
            }
            if (msg.data.keypadLockout !== undefined) {
                const lookup = {0: "unlock", 1: "lock"};
                result.keypad_lockout = utils.getFromLookup(msg.data.keypadLockout, lookup);
            }
            if (msg.data.drConfigWaterTempMin !== undefined) {
                result.low_water_temp_protection = msg.data.drConfigWaterTempMin;
            }
            if (msg.data.ecoMode !== undefined) {
                result.eco_mode = (msg.data.ecoMode ?? -128) / 10;
            }
            return result;
        },
    } satisfies Fz.Converter<"manuSpecificSinope", ManuSpecificSinope, ["attributeReport", "readResponse"]>,
};
const tzLocal = {
    thermostat_occupancy: {
        key: ["thermostat_occupancy"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {0: "unoccupied", 1: "occupied"};
            const sinopeOccupancy = utils.getKey(lookup, value, value as number, Number);
            await entity.write<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", {sinopeOccupancy}, manuSinope);
            return {state: {thermostat_occupancy: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", ["sinopeOccupancy"], manuSinope);
        },
    } satisfies Tz.Converter,
    backlight_autodim: {
        key: ["backlight_auto_dim"],
        convertSet: async (entity, key, value, meta) => {
            const sinopeBacklightParam = utils.getMetaValue(entity, meta.mapped, "sinopeAlternateBacklightAutoDim", "allEqual", false)
                ? {0: "on_demand", 1: "off", 2: "sensing"}
                : {0: "on_demand", 1: "sensing", 2: "off"};
            const sinopeBacklight = utils.getKey(sinopeBacklightParam, value, value as number, Number);
            await entity.write<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", {sinopeBacklight}, manuSinope);
            return {state: {backlight_auto_dim: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", ["sinopeBacklight"], manuSinope);
        },
    } satisfies Tz.Converter,
    main_cycle_output: {
        key: ["main_cycle_output"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {"15_sec": 15, "5_min": 300, "10_min": 600, "15_min": 900, "20_min": 1200, "30_min": 1800};
            await entity.write<"hvacThermostat", SinopeHvacThermostat>(
                "hvacThermostat",
                {sinopeMainCycleOutput: utils.getFromLookup(value, lookup)},
                manuSinope,
            );
            return {state: {main_cycle_output: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", ["sinopeMainCycleOutput"], manuSinope);
        },
    } satisfies Tz.Converter,
    aux_cycle_output: {
        // TH1400ZB specific
        key: ["aux_cycle_output"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {off: 65535, "15_sec": 15, "5_min": 300, "10_min": 600, "15_min": 900, "20_min": 1200, "30_min": 1800};
            await entity.write<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", {sinopeAuxCycleOutput: utils.getFromLookup(value, lookup)});
            return {state: {aux_cycle_output: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"hvacThermostat", SinopeHvacThermostat>("hvacThermostat", ["sinopeAuxCycleOutput"]);
        },
    } satisfies Tz.Converter,
    enable_outdoor_temperature: {
        // DEPRECATED: Use Second Display Mode or control via the timeout
        key: ["enable_outdoor_temperature"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertString(value);
            if (value.toLowerCase() === "on") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {outdoorTempToDisplayTimeout: 10800}, manuSinope);
            } else if (value.toLowerCase() === "off") {
                // set timer to 12 sec in order to disable outdoor temperature
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {outdoorTempToDisplayTimeout: 12}, manuSinope);
            }
            return {state: {enable_outdoor_temperature: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["outdoorTempToDisplayTimeout"], manuSinope);
        },
    } satisfies Tz.Converter,
    second_display_mode: {
        key: ["second_display_mode"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {auto: 0, setpoint: 1, "outdoor temp": 2};
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {
                secondScreenBehavior: utils.getFromLookup(value, lookup),
            });
            return {state: {second_display_mode: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["secondScreenBehavior"]);
        },
    } satisfies Tz.Converter,
    thermostat_outdoor_temperature: {
        key: ["thermostat_outdoor_temperature"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value);
            if (number >= -99.5 && number <= 99.5) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {outdoorTempToDisplay: number * 100}, manuSinope);
            }
            return {state: {thermostat_outdoor_temperature: number}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["outdoorTempToDisplay"], manuSinope);
        },
    } satisfies Tz.Converter,
    outdoor_temperature_timeout: {
        key: ["outdoor_temperature_timeout"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value);
            if (number >= 30 && number <= 64800) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {outdoorTempToDisplayTimeout: number});
                return {state: {outdoor_temperature_timeout: number}};
            }
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["outdoorTempToDisplayTimeout"]);
        },
    } satisfies Tz.Converter,
    thermostat_time: {
        key: ["thermostat_time"],
        convertSet: async (entity, key, value, meta) => {
            if (value === "") {
                const thermostatDate = new Date();
                const thermostatTimeSec = thermostatDate.getTime() / 1000;
                const thermostatTimezoneOffsetSec = thermostatDate.getTimezoneOffset() * 60;
                const currentTimeToDisplay = Math.round(thermostatTimeSec - thermostatTimezoneOffsetSec - 946684800);
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {currentTimeToDisplay}, manuSinope);
            } else if (value !== "") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>(
                    "manuSpecificSinope",
                    {currentTimeToDisplay: value as number},
                    manuSinope,
                );
            }
        },
    } satisfies Tz.Converter,
    floor_control_mode: {
        // TH1300ZB and TH1400ZB specific
        key: ["floor_control_mode"],
        convertSet: async (entity, key, value, meta) => {
            if (typeof value !== "string") {
                return;
            }
            const lookup = {ambiant: 1, floor: 2};
            value = value.toLowerCase();
            // @ts-expect-error ignore
            if (lookup[value] !== undefined) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {
                    floorControlMode: utils.getFromLookup(value, lookup),
                });
            }
            return {state: {floor_control_mode: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["floorControlMode"]);
        },
    } satisfies Tz.Converter,
    ambiant_max_heat_setpoint: {
        // TH1300ZB and TH1400ZB specific
        key: ["ambiant_max_heat_setpoint"],
        convertSet: async (entity, key, value, meta) => {
            // @ts-expect-error ignore
            if ((value >= 5 && value <= 36) || value === "off") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {
                    ambiantMaxHeatSetpointLimit: value === "off" ? -32768 : (value as number) * 100,
                });
                return {state: {ambiant_max_heat_setpoint: value}};
            }
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["ambiantMaxHeatSetpointLimit"]);
        },
    } satisfies Tz.Converter,
    floor_min_heat_setpoint: {
        // TH1300ZB and TH1400ZB specific
        key: ["floor_min_heat_setpoint"],
        convertSet: async (entity, key, value, meta) => {
            // @ts-expect-error ignore
            if ((value >= 5 && value <= 34) || value === "off") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {
                    floorMinHeatSetpointLimit: value === "off" ? -32768 : (value as number) * 100,
                });
                return {state: {floor_min_heat_setpoint: value}};
            }
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["floorMinHeatSetpointLimit"]);
        },
    } satisfies Tz.Converter,
    floor_max_heat_setpoint: {
        // TH1300ZB and TH1400ZB specific
        key: ["floor_max_heat_setpoint"],
        convertSet: async (entity, key, value, meta) => {
            // @ts-expect-error ignore
            if ((value >= 7 && value <= 36) || value === "off") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {
                    floorMaxHeatSetpointLimit: value === "off" ? -32768 : (value as number) * 100,
                });
                return {state: {floor_max_heat_setpoint: value}};
            }
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["floorMaxHeatSetpointLimit"]);
        },
    } satisfies Tz.Converter,
    temperature_sensor: {
        // TH1300ZB and TH1400ZB specific
        key: ["floor_temperature_sensor"],
        convertSet: async (entity, key, value, meta) => {
            if (typeof value !== "string") {
                return;
            }
            const lookup = {"10k": 0, "12k": 1};
            value = value.toLowerCase();
            // @ts-expect-error ignore
            if (lookup[value] !== undefined) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {
                    temperatureSensor: utils.getFromLookup(value, lookup),
                });
            }
            return {state: {floor_temperature_sensor: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["temperatureSensor"]);
        },
    } satisfies Tz.Converter,
    time_format: {
        key: ["time_format"],
        convertSet: async (entity, key, value, meta) => {
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>(
                "manuSpecificSinope",
                {timeFormatToDisplay: utils.getFromLookup(value, {"24h": 0, "12h": 1})},
                manuSinope,
            );
            return {state: {time_format: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["timeFormatToDisplay"], manuSinope);
        },
    } satisfies Tz.Converter,
    connected_load: {
        // TH1400ZB and SW2500ZB
        key: ["connected_load"],
        convertSet: async (entity, key, value, meta) => {
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {connectedLoad: value as number});
            return {state: {connected_load: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["connectedLoad"]);
        },
    } satisfies Tz.Converter,
    aux_connected_load: {
        // TH1400ZB specific
        key: ["aux_connected_load"],
        convertSet: async (entity, key, value, meta) => {
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {auxConnectedLoad: value as number});
            return {state: {aux_connected_load: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["auxConnectedLoad"]);
        },
    } satisfies Tz.Converter,
    pump_protection: {
        // TH1400ZB specific
        key: ["pump_protection"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertString(value);
            if (value.toLowerCase() === "on") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {pumpProtection: 1});
            } else if (value.toLowerCase() === "off") {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {pumpProtection: 255});
            }
            return {state: {pump_protection: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["pumpProtection"]);
        },
    } satisfies Tz.Converter,
    led_intensity_on: {
        // DM25x0ZB and SW2500ZB
        key: ["led_intensity_on"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value);
            if (number >= 0 && number <= 100) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {ledIntensityOn: number});
            }
            return {state: {led_intensity_on: number}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["ledIntensityOn"]);
        },
    } satisfies Tz.Converter,
    led_intensity_off: {
        // DM25x0ZB and SW2500ZB
        key: ["led_intensity_off"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value);
            if (number >= 0 && number <= 100) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {ledIntensityOff: number});
            }
            return {state: {led_intensity_off: number}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["ledIntensityOff"]);
        },
    } satisfies Tz.Converter,
    led_color_on: {
        // DM25x0ZB and SW2500ZB
        key: ["led_color_on"],
        convertSet: async (entity, key, value: KeyValueAny, meta) => {
            const r = value.r >= 0 && value.r <= 255 ? value.r : 0;
            const g = value.g >= 0 && value.g <= 255 ? value.g : 0;
            const b = value.b >= 0 && value.b <= 255 ? value.b : 0;

            const valueHex = r + g * 256 + b * 256 ** 2;
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {ledColorOn: valueHex});
        },
    } satisfies Tz.Converter,
    led_color_off: {
        // DM25x0ZB and SW2500ZB
        key: ["led_color_off"],
        convertSet: async (entity, key, value: KeyValueAny, meta) => {
            const r = value.r >= 0 && value.r <= 255 ? value.r : 0;
            const g = value.g >= 0 && value.g <= 255 ? value.g : 0;
            const b = value.b >= 0 && value.b <= 255 ? value.b : 0;

            const valueHex = r + g * 256 + b * 256 ** 2;
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {ledColorOff: valueHex});
        },
    } satisfies Tz.Converter,
    minimum_brightness: {
        // DM25x0ZB
        key: ["minimum_brightness"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value);
            if (number >= 0 && number <= 3000) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {minimumBrightness: number});
            }
            return {state: {minimumBrightness: number}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["minimumBrightness"]);
        },
    } satisfies Tz.Converter,
    timer_seconds: {
        // DM25x0ZB and SW2500ZB
        key: ["timer_seconds"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value);
            if (number >= 0 && number <= 65535) {
                await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {dimmerTimmer: number});
            }
            return {state: {timer_seconds: number}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["dimmerTimmer"]);
        },
    } satisfies Tz.Converter,
    keypad_lockout: {
        // SW2500ZB and RM3500ZB
        key: ["keypad_lockout"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {unlock: 0, lock: 1};
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {keypadLockout: utils.getFromLookup(value, lookup)});
            return {state: {keypad_lockout: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["keypadLockout"]);
        },
    } satisfies Tz.Converter,
    low_water_temp_protection: {
        // RM3500ZB specific
        key: ["low_water_temp_protection"],
        convertSet: async (entity, key, value, meta) => {
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {drConfigWaterTempMin: value as number});
            return {state: {low_water_temp_protection: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["drConfigWaterTempMin"]);
        },
    } satisfies Tz.Converter,
    ouellet_electrical_measurements: {
        key: ["voltage", "current", "power", "running_state"],
        convertGet: async (entity, key, meta) => {
            await entity.read("haElectricalMeasurement", ["rmsVoltage", "rmsCurrent"]);
            await entity.read("hvacThermostat", ["pIHeatingDemand"]);
        },
    } satisfies Tz.Converter,
    eco_mode: {
        key: ["eco_mode"],
        convertSet: async (entity, key, value, meta) => {
            const defaultedValue: number = (value as number | null) ?? -12.8;
            await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {ecoMode: defaultedValue * 10});
            return {state: {eco_mode: defaultedValue}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["ecoMode"]);
        },
    } satisfies Tz.Converter,
};
export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["HP6000ZB-GE", "HP6000ZB-HS", "HP6000ZB-MA"],
        model: "HP6000ZB",
        vendor: "Sinopé",
        description: "Mini-split air conditioner interface",
        extend: [sinopeExtend.addManuSpecificSinopeCluster()],
        fromZigbee: [
            fz.fan,
            {
                cluster: "hvacThermostat",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const result: Record<string, unknown> = {};
                    if (Object.hasOwn(msg.data, "localTemp")) {
                        result.local_temperature = Number.parseFloat((msg.data["localTemp"] / 100).toFixed(1));
                    }
                    if (Object.hasOwn(msg.data, "systemMode")) {
                        const modeLookup: Record<number, string> = {0: "off", 3: "cool", 4: "heat", 6: "fan_only", 8: "dry"};
                        result.system_mode = modeLookup[msg.data["systemMode"]];
                    }
                    // Unified setpoint to prevent "Range" UI issues in Home Assistant
                    const currentMode = result.system_mode || (meta.state ? meta.state.system_mode : undefined);
                    if (currentMode === "heat" && Object.hasOwn(msg.data, "occupiedHeatingSetpoint")) {
                        result.occupied_heating_setpoint = Number.parseFloat((msg.data["occupiedHeatingSetpoint"] / 100).toFixed(1));
                    } else if ((currentMode === "cool" || currentMode === "dry") && Object.hasOwn(msg.data, "occupiedCoolingSetpoint")) {
                        result.occupied_heating_setpoint = Number.parseFloat((msg.data["occupiedCoolingSetpoint"] / 100).toFixed(1));
                    }
                    return result;
                },
            } satisfies Fz.Converter<"hvacThermostat", undefined, ["attributeReport", "readResponse"]>,
            {
                cluster: "manuSpecificSinope",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const result: Record<string, unknown> = {};
                    const swing = msg.data.swingMode !== undefined ? msg.data.swingMode : (msg.data["610"] as number | undefined);
                    const swingH =
                        msg.data.swingModeHorizontal !== undefined ? msg.data.swingModeHorizontal : (msg.data["611"] as number | undefined);
                    const led = msg.data.displayLed !== undefined ? msg.data.displayLed : (msg.data["613"] as number | undefined);
                    const sound = msg.data.soundConfig !== undefined ? msg.data.soundConfig : (msg.data["614"] as number | undefined);
                    const keypad = msg.data.keypadLockout !== undefined ? msg.data.keypadLockout : (msg.data["2"] as number | undefined);
                    const outdoor =
                        msg.data.outdoorTempToDisplay !== undefined ? msg.data.outdoorTempToDisplay : (msg.data["16"] as number | undefined);
                    const outdoorTimeout =
                        msg.data.outdoorTempToDisplayTimeout !== undefined
                            ? msg.data.outdoorTempToDisplayTimeout
                            : (msg.data["17"] as number | undefined);
                    const eco = msg.data.ecoMode !== undefined ? msg.data.ecoMode : (msg.data["113"] as number | undefined);
                    const balance = msg.data.balancePoint !== undefined ? msg.data.balancePoint : (msg.data["308"] as number | undefined);

                    if (swing !== undefined) result.swing_mode = swing === 1 ? "ON" : "OFF";
                    if (swingH !== undefined) result.swing_horizontal = swingH === 1 ? "ON" : "OFF";
                    if (led !== undefined) result.display_led = led === 1 ? "ON" : "OFF";
                    if (sound !== undefined) result.sound_notification = sound === 1 ? "ON" : "OFF";
                    if (keypad !== undefined) result.keypad_lockout = keypad === 1 ? "lock" : "unlock";
                    if (outdoor !== undefined && outdoor !== -32768) {
                        result.outdoor_temperature = Number.parseFloat((outdoor / 100).toFixed(1));
                    }
                    if (outdoorTimeout !== undefined) result.outdoor_temperature_timeout = outdoorTimeout;
                    if (eco !== undefined && eco !== -128) result.eco_delta_setpoint = eco;
                    if (balance !== undefined && balance !== -32768) {
                        result.balance_point = Number.parseFloat((balance / 100).toFixed(1));
                    }
                    if (msg.data.currentSetpoint !== undefined) {
                        result.occupied_heating_setpoint = Number.parseFloat((msg.data.currentSetpoint / 100).toFixed(1));
                    }
                    return result;
                },
            } satisfies Fz.Converter<"manuSpecificSinope", ManuSpecificSinope, ["attributeReport", "readResponse"]>,
            {
                cluster: "msTemperatureMeasurement",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.measuredValue !== undefined && msg.data.measuredValue !== null && msg.data.measuredValue !== -32768) {
                        return {secondary_temperature: Number.parseFloat((msg.data.measuredValue / 100).toFixed(1))};
                    }
                },
            } satisfies Fz.Converter<"msTemperatureMeasurement", undefined, ["attributeReport", "readResponse"]>,
        ],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_system_mode,
            tz.fan_mode,
            {
                key: ["occupied_heating_setpoint"],
                convertSet: async (entity, key, value, meta) => {
                    const temp = Math.round(Number(value) * 100);
                    const currentMode = meta.state ? meta.state.system_mode : undefined;
                    if (currentMode === "cool" || currentMode === "dry") {
                        await entity.write("hvacThermostat", {occupiedCoolingSetpoint: temp});
                    } else {
                        await entity.write("hvacThermostat", {occupiedHeatingSetpoint: temp});
                    }
                    return {state: {occupied_heating_setpoint: Number(value)}};
                },
            },
            {
                key: ["outdoor_temperature", "thermostat_outdoor_temperature"],
                convertSet: async (entity, key, value, meta) => {
                    const temp = Math.round(Number(value) * 100);
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {outdoorTempToDisplay: temp}, manuSinope);
                    return {state: {outdoor_temperature: Number(value)}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["outdoorTempToDisplay"], manuSinope);
                },
            },
            {
                key: ["outdoor_temperature_timeout"],
                convertSet: async (entity, key, value, meta) => {
                    const timeout = Number(value);
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>(
                        "manuSpecificSinope",
                        {outdoorTempToDisplayTimeout: timeout},
                        manuSinope,
                    );
                    return {state: {outdoor_temperature_timeout: timeout}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["outdoorTempToDisplayTimeout"], manuSinope);
                },
            },
            {
                key: ["swing_mode"],
                convertSet: async (entity, key, value, meta) => {
                    const val = value === "ON" ? 1 : 0;
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {swingMode: val}, manuSinope);
                    return {state: {swing_mode: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["swingMode"], manuSinope);
                },
            },
            {
                key: ["swing_horizontal"],
                convertSet: async (entity, key, value, meta) => {
                    const val = value === "ON" ? 1 : 0;
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {swingModeHorizontal: val}, manuSinope);
                    return {state: {swing_horizontal: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["swingModeHorizontal"], manuSinope);
                },
            },
            {
                key: ["display_led"],
                convertSet: async (entity, key, value, meta) => {
                    const val = value === "ON" ? 1 : 0;
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {displayLed: val}, manuSinope);
                    return {state: {display_led: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["displayLed"], manuSinope);
                },
            },
            {
                key: ["sound_notification"],
                convertSet: async (entity, key, value, meta) => {
                    const val = value === "ON" ? 1 : 0;
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {soundConfig: val}, manuSinope);
                    return {state: {sound_notification: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["soundConfig"], manuSinope);
                },
            },
            {
                key: ["keypad_lockout"],
                convertSet: async (entity, key, value, meta) => {
                    const val = value === "lock" || value === "ON" ? 1 : 0;
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {keypadLockout: val}, manuSinope);
                    return {state: {keypad_lockout: val === 1 ? "lock" : "unlock"}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["keypadLockout"], manuSinope);
                },
            },
            {
                key: ["eco_delta_setpoint"],
                convertSet: async (entity, key, value, meta) => {
                    const val = Number(value);
                    await entity.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {ecoMode: val}, manuSinope);
                    return {state: {eco_delta_setpoint: val}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["ecoMode"], manuSinope);
                },
            },
        ],
        exposes: [
            e
                .climate()
                .withLocalTemperature()
                .withSetpoint("occupied_heating_setpoint", 16, 30, 1)
                .withSystemMode(["off", "heat", "cool", "dry", "fan_only"])
                .withFanMode(["off", "low", "medium", "high", "auto"]),
            e
                .numeric("outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature to display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withDescription("Outdoor temperature display timeout"),
            e.binary("swing_mode", ea.ALL, "ON", "OFF").withDescription("Vertical swing mode"),
            e.binary("swing_horizontal", ea.ALL, "ON", "OFF").withDescription("Horizontal swing mode"),
            e.binary("display_led", ea.ALL, "ON", "OFF").withDescription("Unit LED display"),
            e.binary("sound_notification", ea.ALL, "ON", "OFF").withDescription("Audible beep on command reception"),
            e.binary("keypad_lockout", ea.ALL, "lock", "unlock").withDescription("Physical keypad lockout"),
            e
                .numeric("eco_delta_setpoint", ea.ALL)
                .withUnit("°C")
                .withValueMin(-10)
                .withValueMax(0)
                .withValueStep(1)
                .withDescription("Eco mode temperature offset"),
            e.numeric("secondary_temperature", ea.STATE).withUnit("°C").withDescription("Secondary temperature sensor (if connected)"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["hvacThermostat", "hvacFanCtrl", "manuSpecificSinope"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatSystemMode(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatOccupiedCoolingSetpoint(endpoint);
            await endpoint.configureReporting<"manuSpecificSinope", ManuSpecificSinope>(
                "manuSpecificSinope",
                [
                    {
                        attribute: "currentSetpoint",
                        minimumReportInterval: 1,
                        maximumReportInterval: 3600,
                        reportableChange: 10,
                    },
                ],
                manuSinope,
            );
        },
    },
    {
        zigbeeModel: ["TH1123ZB"],
        model: "TH1123ZB",
        vendor: "Sinopé",
        description: "Zigbee line volt thermostat",
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            sinopeExtend.addSinopeHvacThermostatCluster(),
            m.electricityMeter({configureReporting: false}),
        ],
        fromZigbee: [fzLocal.thermostat, fzLocal.sinope, fz.hvac_user_interface, fz.ignore_temperature_report],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
            tzLocal.main_cycle_output,
            tzLocal.eco_mode,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 30, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 30, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"], ea.ALL, "Mode of the thermostat")
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing"]).withDescription("Control backlight dimming behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
            e.enum("main_cycle_output", ea.ALL, ["15_sec", "15_min"]).withDescription("The length of the control cycle: 15_sec=normal 15_min=fan"),
            e
                .numeric("eco_mode", ea.ALL)
                .withUnit("°C")
                .withValueMin(-10)
                .withValueMax(10)
                .withValueStep(0.5)
                .withDescription("Adjusts temperature setpoint to fulfill demand response")
                .withPreset("disabled", -12.8, "Disables the eco mode"),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = [
                "genBasic",
                "genIdentify",
                "genGroups",
                "hvacThermostat",
                "hvacUserInterfaceCfg",
                "msTemperatureMeasurement",
                "manuSpecificSinope",
            ];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);

            await reporting.temperature(endpoint, {min: 1, max: 0xffff}); // Disable default reporting
            await endpoint.configureReporting("msTemperatureMeasurement", [
                {
                    attribute: "tolerance",
                    minimumReportInterval: 1,
                    maximumReportInterval: 0xffff,
                    reportableChange: 1,
                },
            ]);

            await reporting.bind(endpoint, coordinatorEndpoint, ["seMetering", "haElectricalMeasurement"]);
            await reporting.readMeteringMultiplierDivisor(endpoint);
            await reporting.currentSummDelivered(endpoint, {min: 60, max: 300, change: 10});
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            // Some firmwares (e.g. TH1123ZB-C4) don't support reporting these attributes
            // https://github.com/Koenkk/zigbee2mqtt/issues/32734
            await utils.ignoreUnsupportedAttribute(async () => await reporting.activePower(endpoint, {min: 10, change: 5}), "activePower");
            await utils.ignoreUnsupportedAttribute(async () => await reporting.rmsCurrent(endpoint, {min: 10, change: 50}), "rmsCurrent");
            await utils.ignoreUnsupportedAttribute(async () => await reporting.rmsVoltage(endpoint, {min: 10, change: 50}), "rmsVoltage");
            try {
                await reporting.thermostatSystemMode(endpoint);
            } catch {
                /* Not all support this */
            }
        },
    },
    {
        zigbeeModel: ["TH1124ZB"],
        model: "TH1124ZB",
        vendor: "Sinopé",
        description: "Zigbee line volt thermostat",
        extend: [sinopeExtend.addManuSpecificSinopeCluster(), sinopeExtend.addSinopeHvacThermostatCluster(), m.electricityMeter()],
        fromZigbee: [fzLocal.thermostat, fzLocal.sinope, fz.hvac_user_interface, fz.ignore_temperature_report],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
            tzLocal.main_cycle_output,
            tzLocal.eco_mode,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 30, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 30, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"], ea.ALL, "Mode of the thermostat")
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing"]).withDescription("Control backlight dimming behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
            e.enum("main_cycle_output", ea.ALL, ["15_sec", "15_min"]).withDescription("The length of the control cycle: 15_sec=normal 15_min=fan"),
            e
                .numeric("eco_mode", ea.ALL)
                .withUnit("°C")
                .withValueMin(-10)
                .withValueMax(10)
                .withValueStep(0.5)
                .withDescription("Adjusts temperature setpoint to fulfill demand response")
                .withPreset("disabled", -12.8, "Disables the eco mode"),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = [
                "genBasic",
                "genIdentify",
                "genGroups",
                "hvacThermostat",
                "hvacUserInterfaceCfg",
                "msTemperatureMeasurement",
                "manuSpecificSinope",
            ];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);

            await reporting.temperature(endpoint, {min: 1, max: 0xffff}); // Disable default reporting
            await endpoint.configureReporting("msTemperatureMeasurement", [
                {
                    attribute: "tolerance",
                    minimumReportInterval: 1,
                    maximumReportInterval: 0xffff,
                    reportableChange: 1,
                },
            ]);
            try {
                await reporting.thermostatSystemMode(endpoint);
            } catch {
                /* Not all support this */
            }
        },
    },
    {
        zigbeeModel: ["TH1123ZB-G2"],
        model: "TH1123ZB-G2",
        vendor: "Sinopé",
        description: "Zigbee line volt thermostat",
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            sinopeExtend.addSinopeHvacThermostatCluster(),
            m.electricityMeter({energy: {divisor: 1000, multiplier: 1}}),
        ],
        meta: {sinopeAlternateBacklightAutoDim: true},
        fromZigbee: [fzLocal.thermostat, fzLocal.sinope, fz.hvac_user_interface, fz.ignore_temperature_report],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
            tzLocal.main_cycle_output,
            tzLocal.eco_mode,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 30, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 30, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"], ea.ALL, "Mode of the thermostat")
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing", "off"]).withDescription("Control backlight dimming behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
            e.enum("main_cycle_output", ea.ALL, ["15_sec", "15_min"]).withDescription("The length of the control cycle: 15_sec=normal 15_min=fan"),
            e
                .numeric("eco_mode", ea.ALL)
                .withUnit("°C")
                .withValueMin(-10)
                .withValueMax(10)
                .withValueStep(0.5)
                .withDescription("Adjusts temperature setpoint to fulfill demand response")
                .withPreset("disabled", -12.8, "Disables the eco mode"),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = [
                "genBasic",
                "genIdentify",
                "genGroups",
                "hvacThermostat",
                "hvacUserInterfaceCfg",
                "msTemperatureMeasurement",
                "manuSpecificSinope",
                "seMetering",
                "haElectricalMeasurement",
            ];
            // This G2 version has limited memory space
            // from experimenting we can configure a maximum of 8 reporting entities
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            const thermostatDate = new Date();
            const thermostatTimeSec = thermostatDate.getTime() / 1000;
            const thermostatTimezoneOffsetSec = thermostatDate.getTimezoneOffset() * 60;
            const currentTimeToDisplay = Math.round(thermostatTimeSec - thermostatTimezoneOffsetSec - 946684800);
            await endpoint.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {currentTimeToDisplay}, manuSinope);
            await endpoint.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {secondScreenBehavior: 0}, manuSinope); // Mode auto

            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatRunningState(endpoint, {min: 1, max: 0xffff});

            await endpoint.configureReporting("msTemperatureMeasurement", [
                {
                    attribute: "tolerance",
                    minimumReportInterval: 1,
                    maximumReportInterval: 0xffff,
                    reportableChange: 1,
                },
            ]);

            await reporting.readMeteringMultiplierDivisor(endpoint);
            await reporting.currentSummDelivered(endpoint, {min: 60, max: 300, change: 10});

            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await endpoint.configureReporting("haElectricalMeasurement", [
                {attribute: "rmsVoltage", minimumReportInterval: 60, maximumReportInterval: 300, reportableChange: 5},
                {attribute: "rmsCurrent", minimumReportInterval: 10, maximumReportInterval: 60, reportableChange: 0.1},
                {attribute: "activePower", minimumReportInterval: 10, maximumReportInterval: 60, reportableChange: 5},
            ]);

            // for some older version it migth still work
            try {
                await reporting.thermostatUnoccupiedHeatingSetpoint(endpoint);
            } catch {
                /* Do nothing */
            }
        },
    },
    {
        zigbeeModel: ["TH1124ZB-G2"],
        model: "TH1124ZB-G2",
        vendor: "Sinopé",
        description: "Zigbee line volt thermostat",
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            sinopeExtend.addSinopeHvacThermostatCluster(),
            m.electricityMeter({energy: {divisor: 1000, multiplier: 1}}),
        ],
        meta: {sinopeAlternateBacklightAutoDim: true},
        fromZigbee: [fzLocal.thermostat, fzLocal.sinope, fz.hvac_user_interface, fz.ignore_temperature_report],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
            tzLocal.main_cycle_output,
            tzLocal.eco_mode,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 30, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 30, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"], ea.ALL, "Mode of the thermostat")
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing", "off"]).withDescription("Control backlight dimming behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
            e.enum("main_cycle_output", ea.ALL, ["15_sec", "15_min"]).withDescription("The length of the control cycle: 15_sec=normal 15_min=fan"),
            e
                .numeric("eco_mode", ea.ALL)
                .withUnit("°C")
                .withValueMin(-10)
                .withValueMax(10)
                .withValueStep(0.5)
                .withDescription("Adjusts temperature setpoint to fulfill demand response")
                .withPreset("disabled", -12.8, "Disables the eco mode"),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = [
                "genBasic",
                "genIdentify",
                "genGroups",
                "hvacThermostat",
                "hvacUserInterfaceCfg",
                "msTemperatureMeasurement",
                "manuSpecificSinope",
                "seMetering",
                "haElectricalMeasurement",
            ];
            // This G2 version has limited memory space
            // from experimenting we can configure a maximum of 8 reporting entities
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            const thermostatDate = new Date();
            const thermostatTimeSec = thermostatDate.getTime() / 1000;
            const thermostatTimezoneOffsetSec = thermostatDate.getTimezoneOffset() * 60;
            const currentTimeToDisplay = Math.round(thermostatTimeSec - thermostatTimezoneOffsetSec - 946684800);
            await endpoint.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {currentTimeToDisplay}, manuSinope);
            await endpoint.write<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", {secondScreenBehavior: 0}, manuSinope); // Mode auto

            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatRunningState(endpoint, {min: 1, max: 0xffff});

            await endpoint.configureReporting("msTemperatureMeasurement", [
                {
                    attribute: "tolerance",
                    minimumReportInterval: 1,
                    maximumReportInterval: 0xffff,
                    reportableChange: 1,
                },
            ]);

            await reporting.readMeteringMultiplierDivisor(endpoint);
            await reporting.currentSummDelivered(endpoint, {min: 60, max: 300, change: 10});

            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await endpoint.configureReporting("haElectricalMeasurement", [
                {attribute: "rmsVoltage", minimumReportInterval: 60, maximumReportInterval: 300, reportableChange: 5},
                {attribute: "rmsCurrent", minimumReportInterval: 10, maximumReportInterval: 60, reportableChange: 0.1},
                {attribute: "activePower", minimumReportInterval: 10, maximumReportInterval: 60, reportableChange: 5},
            ]);

            // for some older version it migth still work
            try {
                await reporting.thermostatUnoccupiedHeatingSetpoint(endpoint);
            } catch {
                /* Do nothing */
            }
        },
    },
    {
        zigbeeModel: ["TH1300ZB", "TH1320ZB-04"],
        model: "TH1300ZB",
        vendor: "Sinopé",
        description: "Zigbee smart floor heating thermostat",
        whiteLabel: [
            {model: "TH1320ZB-04", vendor: "Sinopé", description: "Zigbee smart floor heating thermostat", fingerprint: [{modelID: "TH1320ZB-04"}]},
        ],
        extend: [sinopeExtend.addManuSpecificSinopeCluster(), sinopeExtend.addSinopeHvacThermostatCluster(), m.electricityMeter()],
        fromZigbee: [fzLocal.thermostat, fzLocal.sinope, fz.hvac_user_interface, fz.ignore_temperature_report],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
            tzLocal.floor_control_mode,
            tzLocal.ambiant_max_heat_setpoint,
            tzLocal.floor_min_heat_setpoint,
            tzLocal.floor_max_heat_setpoint,
            tzLocal.temperature_sensor,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 36, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 36, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"], ea.ALL, "Mode of the thermostat")
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing"]).withDescription("Control backlight dimming behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
            e.numeric("floor_temperature", ea.STATE).withUnit("°C").withDescription("Floor temperature (read-only, poll on demand)"),
            e.numeric("room_temperature", ea.STATE).withUnit("°C").withDescription("Room temperature (read-only, poll on demand)"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = [
                "genBasic",
                "genIdentify",
                "genGroups",
                "hvacThermostat",
                "hvacUserInterfaceCfg",
                "msTemperatureMeasurement",
                "manuSpecificSinope",
            ];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);

            try {
                await reporting.thermostatKeypadLockMode(endpoint);
            } catch {
                // Not all support this: https://github.com/Koenkk/zigbee2mqtt/issues/3760
            }

            await endpoint.configureReporting<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", [
                {attribute: "GFCiStatus", minimumReportInterval: 1, maximumReportInterval: constants.repInterval.HOUR, reportableChange: 1},
            ]);
            await endpoint.configureReporting<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", [
                {attribute: "floorLimitStatus", minimumReportInterval: 1, maximumReportInterval: constants.repInterval.HOUR, reportableChange: 1},
            ]);
            await reporting.temperature(endpoint, {min: 1, max: 0xffff}); // disable reporting

            // floorTemperature (0x0107) and roomTemperature (0x010D) do not support configureReporting
            // (device returns UNREPORTABLE_ATTRIBUTE). Perform an initial read on pairing; ongoing sync
            // is handled by piggybacking on local_temperature reports in fzLocal.thermostat.
            await endpoint.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["floorTemperature", "roomTemperature"], {
                manufacturerCode: Zcl.ManufacturerCode.SINOPE_TECHNOLOGIES,
            });
        },
    },
    {
        zigbeeModel: ["OTH3600-GA-ZB"],
        model: "OTH3600-GA-ZB",
        vendor: "Ouellet",
        description: "Zigbee smart floor heating thermostat",
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            m.identify(),
            m.thermostat({
                localTemperature: {},
                setpoints: {values: {occupiedHeatingSetpoint: {min: 7, max: 30, step: 0.5}}},
                systemMode: {values: ["off", "heat"], configure: {reporting: false}},
                piHeatingDemand: {values: ea.STATE_GET, dontMapPIHeatingDemand: true, configure: {reporting: false}},
            }),
            m.thermostatUi({reporting: false}),
            m.temperature(),
            m.electricityMeter({cluster: "metering", configureReporting: false, power: false}),
        ],
        fromZigbee: [fzLocal.sinope, fzLocal.ouellet_electrical_measurement, fzLocal.ouellet_heating_demand],
        toZigbee: [
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.ouellet_electrical_measurements,
        ],
        exposes: [
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e.voltage().withAccess(ea.STATE_GET),
            e.current().withAccess(ea.STATE_GET),
            e.power().withAccess(ea.STATE_GET),
            e.enum("running_state", ea.STATE_GET, ["idle", "heat"]).withDescription("Heating state calculated from PI heating demand"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);

            // The OTH3600 rejects reporting configuration for systemMode/keypadLockout and does not expose runningState.
            // The modern extends above configure only the attributes confirmed to support reporting.
            await endpoint.read("hvacThermostat", ["localTemp", "occupiedHeatingSetpoint", "systemMode", "pIHeatingDemand"]);
            await endpoint.read("hvacUserInterfaceCfg", ["keypadLockout", "tempDisplayMode"]);
            await endpoint.read("haElectricalMeasurement", ["rmsVoltage", "rmsCurrent"]);
            await reporting.readMeteringMultiplierDivisor(endpoint);
            await endpoint.read("seMetering", ["currentSummDelivered"]);
            await endpoint.read<"manuSpecificSinope", ManuSpecificSinope>(
                "manuSpecificSinope",
                ["outdoorTempToDisplay", "outdoorTempToDisplayTimeout", "secondScreenBehavior"],
                manuSinope,
            );
        },
    },
    {
        zigbeeModel: ["TH1400ZB"],
        model: "TH1400ZB",
        vendor: "Sinopé",
        description: "Zigbee low volt thermostat",
        extend: [sinopeExtend.addManuSpecificSinopeCluster(), sinopeExtend.addSinopeHvacThermostatCluster()],
        fromZigbee: [
            fzLocal.thermostat,
            fzLocal.sinope,
            fz.hvac_user_interface,
            fz.electrical_measurement,
            fz.metering,
            fz.ignore_temperature_report,
        ],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
            tzLocal.floor_control_mode,
            tzLocal.ambiant_max_heat_setpoint,
            tzLocal.floor_min_heat_setpoint,
            tzLocal.floor_max_heat_setpoint,
            tzLocal.temperature_sensor,
            tz.thermostat_min_heat_setpoint_limit,
            tz.thermostat_max_heat_setpoint_limit,
            tzLocal.connected_load,
            tzLocal.aux_connected_load,
            tzLocal.main_cycle_output,
            tzLocal.aux_cycle_output,
            tzLocal.pump_protection,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 36, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 36, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"])
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.max_heat_setpoint_limit(5, 36, 0.5),
            e.min_heat_setpoint_limit(5, 36, 0.5),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing"]).withDescription("The display backlight behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
            e
                .numeric("connected_load", ea.ALL)
                .withUnit("W")
                .withValueMin(1)
                .withValueMax(20000)
                .withDescription("The power in watts of the electrical load connected to the device"),
            e.enum("floor_control_mode", ea.ALL, ["ambiant", "floor"]).withDescription("Control mode using floor or ambient temperature"),
            e
                .numeric("floor_max_heat_setpoint", ea.ALL)
                .withUnit("°C")
                .withValueMin(7)
                .withValueMax(36)
                .withValueStep(0.5)
                .withPreset("off", "off", "Use minimum permitted value")
                .withDescription("The maximum floor temperature limit of the floor when in ambient control mode"),
            e
                .numeric("floor_min_heat_setpoint", ea.ALL)
                .withUnit("°C")
                .withValueMin(5)
                .withValueMax(34)
                .withValueStep(0.5)
                .withPreset("off", "off", "Use minimum permitted value")
                .withDescription("The minimum floor temperature limit of the floor when in ambient control mode"),
            e
                .numeric("ambiant_max_heat_setpoint", ea.ALL)
                .withUnit("°C")
                .withValueMin(5)
                .withValueMax(36)
                .withValueStep(0.5)
                .withPreset("off", "off", "Use minimum permitted value")
                .withDescription("The maximum ambient temperature limit when in floor control mode"),
            e.enum("floor_temperature_sensor", ea.ALL, ["10k", "12k"]).withDescription("The floor sensor"),
            e
                .enum("main_cycle_output", ea.ALL, ["15_sec", "5_min", "10_min", "15_min", "20_min", "30_min"])
                .withDescription("The length of the control cycle according to the type of load connected to the thermostats"),
            e
                .enum("aux_cycle_output", ea.ALL, ["off", "15_sec", "5_min", "10_min", "15_min", "20_min", "30_min"])
                .withDescription("The length of the control cycle according to the type of auxiliary load connected to the thermostats"),
            e.binary("pump_protection", ea.ALL, "ON", "OFF").withDescription("This function prevents the seizure of the pump"),
            e
                .numeric("aux_connected_load", ea.ALL)
                .withUnit("W")
                .withValueMin(0)
                .withValueMax(20000)
                .withDescription("The power in watts of the heater connected to the auxiliary output of the thermostat"),
            e.numeric("floor_temperature", ea.STATE).withUnit("°C").withDescription("Floor temperature (read-only, poll on demand)"),
            e.numeric("room_temperature", ea.STATE).withUnit("°C").withDescription("Room temperature (read-only, poll on demand)"),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = [
                "genBasic",
                "genIdentify",
                "genGroups",
                "hvacThermostat",
                "hvacUserInterfaceCfg",
                "msTemperatureMeasurement",
                "manuSpecificSinope",
            ];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);

            try {
                await reporting.thermostatSystemMode(endpoint);
            } catch {
                /* Not all support this */
            }

            await endpoint.read("hvacThermostat", [
                "occupiedHeatingSetpoint",
                "localTemp",
                "systemMode",
                "pIHeatingDemand",
                "maxHeatSetpointLimit",
                "minHeatSetpointLimit",
            ]);
            // zigbee-herdsman rejects mixing manufacturer-specific and standard attributes in one read
            await endpoint.read<"hvacThermostat", SinopeHvacThermostat>(
                "hvacThermostat",
                ["sinopeBacklight", "sinopeMainCycleOutput", "sinopeAuxCycleOutput"],
                manuSinope,
            );
            await endpoint.read("hvacUserInterfaceCfg", ["keypadLockout", "tempDisplayMode"]);
            await endpoint.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", [
                "timeFormatToDisplay",
                "connectedLoad",
                "auxConnectedLoad",
                "floorControlMode",
                "floorMinHeatSetpointLimit",
                "floorMaxHeatSetpointLimit",
                "ambiantMaxHeatSetpointLimit",
                "outdoorTempToDisplayTimeout",
                "temperatureSensor",
                "pumpProtection",
            ]);
            // floorTemperature (0x0107) and roomTemperature (0x010D) do not support configureReporting.
            // Perform an initial read on pairing; ongoing sync is handled in fzLocal.thermostat.
            await endpoint.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["floorTemperature", "roomTemperature"], manuSinope);

            await reporting.temperature(endpoint, {min: 1, max: 0xffff}); // disable reporting
        },
    },
    {
        zigbeeModel: ["TH1500ZB"],
        model: "TH1500ZB",
        vendor: "Sinopé",
        description: "Zigbee dual pole line volt thermostat",
        extend: [sinopeExtend.addManuSpecificSinopeCluster(), sinopeExtend.addSinopeHvacThermostatCluster(), m.electricityMeter()],
        fromZigbee: [
            fzLocal.thermostat,
            fzLocal.sinope,
            fz.hvac_user_interface,
            fz.electrical_measurement,
            fz.metering,
            fz.ignore_temperature_report,
        ],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
            tz.thermostat_system_mode,
            tzLocal.backlight_autodim,
            tzLocal.thermostat_time,
            tzLocal.time_format,
            tzLocal.enable_outdoor_temperature,
            tzLocal.second_display_mode,
            tzLocal.thermostat_outdoor_temperature,
            tzLocal.outdoor_temperature_timeout,
            tzLocal.thermostat_occupancy,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 30, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 5, 30, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat"], ea.ALL, "Mode of the thermostat")
                .withPiHeatingDemand()
                .withRunningState(["idle", "heat"], ea.STATE),
            e.enum("thermostat_occupancy", ea.ALL, ["unoccupied", "occupied"]).withDescription("Occupancy state of the thermostat"),
            e
                .enum("second_display_mode", ea.ALL, ["auto", "setpoint", "outdoor temp"])
                .withDescription(
                    'Displays the outdoor temperature and then returns to the set point in "auto" mode, or clears ' +
                        'in "outdoor temp" mode when expired.',
                ),
            e
                .numeric("thermostat_outdoor_temperature", ea.ALL)
                .withUnit("°C")
                .withValueMin(-99.5)
                .withValueMax(99.5)
                .withValueStep(0.5)
                .withDescription("Outdoor temperature for the secondary display"),
            e
                .numeric("outdoor_temperature_timeout", ea.ALL)
                .withUnit("s")
                .withValueMin(30)
                .withValueMax(64800)
                .withPreset("15 min", 900, "15 minutes")
                .withPreset("30 min", 1800, "30 minutes")
                .withPreset("1 hour", 3600, "1 hour")
                .withDescription("Time in seconds after which the outdoor temperature is considered to have expired"),
            e
                .binary("enable_outdoor_temperature", ea.ALL, "ON", "OFF")
                .withDescription("DEPRECATED: Use second_display_mode or control via outdoor_temperature_timeout"),
            e
                .enum("temperature_display_mode", ea.ALL, ["celsius", "fahrenheit"])
                .withDescription("The temperature format displayed on the thermostat screen"),
            e.enum("time_format", ea.ALL, ["24h", "12h"]).withDescription("The time format featured on the thermostat display"),
            e.enum("backlight_auto_dim", ea.ALL, ["on_demand", "sensing"]).withDescription("Control backlight dimming behavior"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock1"]).withDescription("Enables or disables the device’s buttons"),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genBasic", "genIdentify", "genGroups", "hvacThermostat", "hvacUserInterfaceCfg", "msTemperatureMeasurement"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatPIHeatingDemand(endpoint);
        },
    },
    {
        zigbeeModel: ["SW2500ZB"],
        model: "SW2500ZB",
        vendor: "Sinopé",
        description: "Zigbee smart light switch",
        // Some SW2500ZB firmware variants reject `seMetering` config/reporting and
        // also fail `instantaneousDemand` reads with UNSUPPORTED_ATTRIBUTE.
        // Keep metering support for delivered energy, but disable power handling.
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            m.onOff(),
            m.electricityMeter({cluster: "metering", configureReporting: false, power: false}),
        ],
        fromZigbee: [fzLocal.sinope],
        toZigbee: [
            tzLocal.timer_seconds,
            tzLocal.led_intensity_on,
            tzLocal.led_intensity_off,
            tzLocal.led_color_on,
            tzLocal.led_color_off,
            tzLocal.keypad_lockout,
            tzLocal.connected_load,
        ],
        exposes: [
            e.action(["up_single", "up_double", "up_hold", "down_single", "down_double", "down_hold"]),
            e
                .numeric("timer_seconds", ea.ALL)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(65535)
                .withPreset("Disabled", 0, "disabled")
                .withDescription("Automatically turn off load after x seconds"),
            e
                .numeric("led_intensity_on", ea.ALL)
                .withUnit("%")
                .withValueMin(0)
                .withValueMax(100)
                .withDescription("Control status LED intensity when load ON"),
            e
                .numeric("led_intensity_off", ea.ALL)
                .withUnit("%")
                .withValueMin(0)
                .withValueMax(100)
                .withDescription("Control status LED intensity when load OFF"),
            e
                .composite("led_color_on", "led_color_on", ea.SET)
                .withFeature(e.numeric("r", ea.SET))
                .withFeature(e.numeric("g", ea.SET))
                .withFeature(e.numeric("b", ea.SET))
                .withDescription("Control status LED color when load ON"),
            e
                .composite("led_color_off", "led_color_off", ea.SET)
                .withFeature(e.numeric("r", ea.SET))
                .withFeature(e.numeric("g", ea.SET))
                .withFeature(e.numeric("b", ea.SET))
                .withDescription("Control status LED color when load OFF"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock"]).withDescription("Enables or disables the device’s buttons"),
            e.numeric("connected_load", ea.ALL).withUnit("W").withValueMin(0).withValueMax(1800).withDescription("Load connected in watt"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["manuSpecificSinope"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            const payload = [
                {
                    attribute: "actionReport" as const,
                    minimumReportInterval: 0,
                    maximumReportInterval: 0,
                    reportableChange: 0,
                },
            ];
            await endpoint.configureReporting<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", payload);
        },
    },
    {
        zigbeeModel: ["DM2500ZB"],
        model: "DM2500ZB",
        vendor: "Sinopé",
        description: "Zigbee smart dimmer",
        extend: [sinopeExtend.addManuSpecificSinopeCluster(), m.light({configureReporting: true})],
        fromZigbee: [fzLocal.sinope],
        toZigbee: [
            tzLocal.timer_seconds,
            tzLocal.led_intensity_on,
            tzLocal.led_intensity_off,
            tzLocal.minimum_brightness,
            tzLocal.led_color_on,
            tzLocal.led_color_off,
        ],
        exposes: [
            e
                .numeric("timer_seconds", ea.ALL)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(65535)
                .withPreset("Disabled", 0, "disabled")
                .withDescription("Automatically turn off load after x seconds"),
            e
                .numeric("led_intensity_on", ea.ALL)
                .withUnit("%")
                .withValueMin(0)
                .withValueMax(100)
                .withDescription("Control status LED intensity when load ON"),
            e
                .numeric("led_intensity_off", ea.ALL)
                .withUnit("%")
                .withValueMin(0)
                .withValueMax(100)
                .withDescription("Control status LED when load OFF"),
            e.numeric("minimum_brightness", ea.ALL).withValueMin(0).withValueMax(3000).withDescription("Control minimum dimmer brightness"),
            e
                .composite("led_color_on", "led_color_on", ea.SET)
                .withFeature(e.numeric("r", ea.SET))
                .withFeature(e.numeric("g", ea.SET))
                .withFeature(e.numeric("b", ea.SET))
                .withDescription("Control status LED color when load ON"),
            e
                .composite("led_color_off", "led_color_off", ea.SET)
                .withFeature(e.numeric("r", ea.SET))
                .withFeature(e.numeric("g", ea.SET))
                .withFeature(e.numeric("b", ea.SET))
                .withDescription("Control status LED color when load OFF"),
        ],
    },
    {
        zigbeeModel: ["DM2550ZB"],
        model: "DM2550ZB",
        vendor: "Sinopé",
        description: "Zigbee Adaptive phase smart dimmer",
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            m.light({configureReporting: true}),
            m.electricityMeter({energy: {divisor: 1000, multiplier: 1}}),
        ],
        fromZigbee: [fzLocal.sinope],
        toZigbee: [
            tzLocal.timer_seconds,
            tzLocal.led_intensity_on,
            tzLocal.led_intensity_off,
            tzLocal.minimum_brightness,
            tzLocal.led_color_on,
            tzLocal.led_color_off,
        ],
        exposes: [
            e
                .numeric("timer_seconds", ea.ALL)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(65535)
                .withPreset("Disabled", 0, "disabled")
                .withDescription("Automatically turn off load after x seconds"),
            e
                .numeric("led_intensity_on", ea.ALL)
                .withUnit("%")
                .withValueMin(0)
                .withValueMax(100)
                .withDescription("Control status LED intensity when load ON"),
            e
                .numeric("led_intensity_off", ea.ALL)
                .withUnit("%")
                .withValueMin(0)
                .withValueMax(100)
                .withDescription("Control status LED when load OFF"),
            e.numeric("minimum_brightness", ea.ALL).withValueMin(0).withValueMax(3000).withDescription("Control minimum dimmer brightness"),
            e
                .composite("led_color_on", "led_color_on", ea.SET)
                .withFeature(e.numeric("r", ea.SET))
                .withFeature(e.numeric("g", ea.SET))
                .withFeature(e.numeric("b", ea.SET))
                .withDescription("Control status LED color when load ON"),
            e
                .composite("led_color_off", "led_color_off", ea.SET)
                .withFeature(e.numeric("r", ea.SET))
                .withFeature(e.numeric("g", ea.SET))
                .withFeature(e.numeric("b", ea.SET))
                .withDescription("Control status LED color when load OFF"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["manuSpecificSinope"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
        },
    },
    {
        zigbeeModel: ["SP2600ZB"],
        model: "SP2600ZB",
        vendor: "Sinopé",
        description: "Zigbee smart plug",
        extend: [sinopeExtend.addManuSpecificSinopeCluster(), m.onOff(), m.electricityMeter({energy: {divisor: 1000, multiplier: 1}})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["manuSpecificSinope"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
        },
    },
    {
        zigbeeModel: ["SP2610ZB"],
        model: "SP2610ZB",
        vendor: "Sinopé",
        description: "Zigbee smart plug",
        extend: [m.onOff(), m.electricityMeter({energy: {divisor: 1000, multiplier: 1}})],
    },
    {
        zigbeeModel: ["RM3250ZB"],
        model: "RM3250ZB",
        vendor: "Sinopé",
        description: "50A Smart electrical load controller",
        extend: [m.onOff(), m.electricityMeter()],
    },
    {
        zigbeeModel: ["WL4200"],
        model: "WL4200",
        vendor: "Sinopé",
        description: "Zigbee smart water leak detector",
        fromZigbee: [fz.ias_water_leak_alarm_1, fz.temperature, fz.battery],
        exposes: [e.water_leak(), e.battery_low(), e.temperature(), e.battery()],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genPowerCfg", "msTemperatureMeasurement"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.temperature(endpoint, {min: 600, max: constants.repInterval.MAX, change: 100});
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.batteryAlarmState(endpoint);
        },
    },
    {
        zigbeeModel: ["WL4200S"],
        model: "WL4200S",
        vendor: "Sinopé",
        description: "Zigbee smart water leak detector with external sensor",
        fromZigbee: [fz.ias_water_leak_alarm_1, fz.temperature, fz.battery],
        toZigbee: [],
        exposes: [e.water_leak(), e.battery_low(), e.temperature(), e.battery()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genPowerCfg", "msTemperatureMeasurement"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.temperature(endpoint, {min: 600, max: constants.repInterval.MAX, change: 100});
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.batteryAlarmState(endpoint);
        },
    },
    {
        zigbeeModel: ["WL4210"],
        model: "WL4210",
        vendor: "Sinopé",
        description: "Zigbee smart water leak detector with external sensor",
        fromZigbee: [fz.ias_water_leak_alarm_1, fz.temperature, fz.battery],
        toZigbee: [],
        exposes: [e.water_leak(), e.battery_low(), e.temperature(), e.battery()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genPowerCfg", "msTemperatureMeasurement"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.temperature(endpoint, {min: 600, max: constants.repInterval.MAX, change: 100});
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.batteryAlarmState(endpoint);
        },
    },
    {
        zigbeeModel: ["VA4200WZ"],
        model: "VA4200WZ",
        vendor: "Sinopé",
        description: 'Zigbee smart water valve (3/4")',
        fromZigbee: [fz.cover_position_via_brightness, fz.cover_state_via_onoff, fz.battery],
        toZigbee: [tz.cover_via_brightness],
        exposes: [e.valve_switch(), e.valve_position(), e.battery_low(), e.battery()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genOnOff", "genLevelCtrl", "genPowerCfg"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.onOff(endpoint);
            await reporting.brightness(endpoint); // valve position
        },
    },
    {
        zigbeeModel: ["VA4201WZ"],
        model: "VA4201WZ",
        vendor: "Sinopé",
        description: 'Zigbee smart water valve (1")',
        fromZigbee: [fz.cover_position_via_brightness, fz.cover_state_via_onoff, fz.battery],
        toZigbee: [tz.cover_via_brightness],
        exposes: [e.valve_switch(), e.valve_position(), e.battery_low(), e.battery()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genOnOff", "genLevelCtrl", "genPowerCfg"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.onOff(endpoint);
            await reporting.brightness(endpoint); // valve position
        },
    },
    {
        zigbeeModel: ["VA4220ZB"],
        model: "VA4220ZB",
        vendor: "Sinopé",
        description: "Sedna smart water valve",
        extend: [sinopeExtend.addManuSpecificSinopeCluster()],
        fromZigbee: [fz.ignore_iaszone_statuschange, fz.cover_position_via_brightness, fz.cover_state_via_onoff, fz.battery, fz.metering],
        toZigbee: [tz.cover_via_brightness],
        meta: {battery: {voltageToPercentage: {min: 5400, max: 6800}}},
        exposes: [e.valve_switch(), e.valve_position(), e.battery_low(), e.battery(), e.battery_voltage()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genBasic", "genGroups", "genOnOff", "ssIasZone", "genLevelCtrl", "genPowerCfg", "seMetering", "manuSpecificSinope"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.onOff(endpoint);
            await reporting.brightness(endpoint); // valve position
            try {
                await reporting.batteryVoltage(endpoint);
            } catch {
                /* Do Nothing */
            }
            try {
                await reporting.batteryAlarmState(endpoint);
            } catch {
                /* Do Nothing */
            }
        },
    },
    {
        zigbeeModel: ["RM3500ZB"],
        model: "RM3500ZB",
        vendor: "Sinopé",
        description: "Calypso smart water heater controller",
        extend: [
            sinopeExtend.addManuSpecificSinopeCluster(),
            m.onOff({powerOnBehavior: false}),
            m.electricityMeter({energy: {divisor: 1000, multiplier: 1}}),
        ],
        fromZigbee: [fzLocal.ias_water_leak_alarm, fzLocal.sinope, fz.temperature],
        toZigbee: [tzLocal.low_water_temp_protection, tzLocal.keypad_lockout],
        exposes: [
            e
                .numeric("low_water_temp_protection", ea.ALL)
                .withUnit("°C")
                .withValueMin(0)
                .withValueMax(65)
                .withValueStep(1)
                .withDescription("Temperature at which water heating will resume automatically (default: 45°C)"),
            e.enum("keypad_lockout", ea.ALL, ["unlock", "lock"]).withDescription("Enables or disables the physical button"),
            e.water_leak(),
            e.temperature(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["msTemperatureMeasurement", "ssIasZone", "manuSpecificSinope"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.temperature(endpoint, {min: 60, max: 60, change: 0}); // divider 100: 0.1C
            await endpoint.configureReporting("ssIasZone", [
                {attribute: "zoneStatus", minimumReportInterval: 1, maximumReportInterval: constants.repInterval.HOUR, reportableChange: 1},
            ]);
            await endpoint.configureReporting<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", [
                {attribute: "keypadLockout", minimumReportInterval: 1, maximumReportInterval: constants.repInterval.HOUR, reportableChange: 1},
            ]);
            await endpoint.read<"manuSpecificSinope", ManuSpecificSinope>("manuSpecificSinope", ["keypadLockout", "drConfigWaterTempMin"]);
        },
    },
    {
        zigbeeModel: ["LM4110-ZB"],
        model: "LM4110ZB",
        vendor: "Sinopé",
        description: "Tank level monitor",
        fromZigbee: [fz.battery, fz.temperature, fzLocal.tank_level],
        toZigbee: [],
        exposes: [
            e.battery_low(),
            e.battery(),
            e.temperature(),
            e.numeric("tank_level", ea.STATE).withUnit("%").withValueMin(0).withValueMax(100).withDescription("Percent volume remaining in tank"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genPowerCfg", "msTemperatureMeasurement", "genAnalogInput"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.batteryAlarmState(endpoint);
            await reporting.temperature(endpoint);

            const payload = reporting.payload<"genAnalogInput">("presentValue", 10, constants.repInterval.HOUR, 1);
            await endpoint.configureReporting("genAnalogInput", payload);
            await endpoint.read("genAnalogInput", ["presentValue"]);
        },
    },
];
