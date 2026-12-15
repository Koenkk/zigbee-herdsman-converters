import {Zcl} from "zigbee-herdsman";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

interface SenoroAlarmCfg {
    attributes: {sirenDuration: number; alarmDuration: number; shockSirenDuration: number; shockDuration: number};
    commands: never;
    commandResponses: never;
}

interface SenoroWindowCfg {
    attributes: {windowClosedSignal: number};
    commands: never;
    commandResponses: never;
}

interface SenoroVibrationCfg {
    attributes: {vibrationLimit: number};
    commands: never;
    commandResponses: never;
}

interface SenoroAlarmAck {
    attributes: {alarmAck: number};
    commands: never;
    commandResponses: never;
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_ytx9fudw"]),
        model: "Senoro.Win",
        vendor: "Senoro",
        description: "Senoro window alarm",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            // Here you should put all functionality that your device exposes
            e.enum("opening_state", ea.STATE, ["open", "closed", "tilted"]).withDescription("Opening state"),
            e.binary("alarm", ea.STATE_SET, true, false).withDescription("Alarm state"),
            e.battery(),
        ],
        meta: {
            // All datapoints go in here
            tuyaDatapoints: [
                [101, "opening_state", tuya.valueConverterBasic.lookup({open: 0, closed: 1, tilted: 2})],
                [16, "alarm", tuya.valueConverter.raw],
                [2, "battery", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["vitrum_w1"],
        model: "Vitrum",
        vendor: "Senoro",
        description: "Window sensor with break-in and vibration alarm",
        extend: [
            // Results in the `setup_mode` and `magnetic_status` properties
            m.deviceEndpoints({endpoints: {mode: 107, status: 111}}),
            m.deviceAddCustomCluster("senoroAlarmCfg", {
                name: "senoroAlarmCfg",
                ID: 0xfc00,
                attributes: {
                    sirenDuration: {name: "sirenDuration", ID: 0x0000, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    alarmDuration: {name: "alarmDuration", ID: 0x0001, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    shockSirenDuration: {name: "shockSirenDuration", ID: 0x0002, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    shockDuration: {name: "shockDuration", ID: 0x0003, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.deviceAddCustomCluster("senoroWindowCfg", {
                name: "senoroWindowCfg",
                ID: 0xfc01,
                attributes: {
                    windowClosedSignal: {name: "windowClosedSignal", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.deviceAddCustomCluster("senoroVibrationCfg", {
                name: "senoroVibrationCfg",
                ID: 0xfc02,
                attributes: {
                    vibrationLimit: {name: "vibrationLimit", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.deviceAddCustomCluster("senoroAlarmAck", {
                name: "senoroAlarmAck",
                ID: 0xfc03,
                attributes: {
                    alarmAck: {name: "alarmAck", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery({voltage: true, voltageReporting: true}),
            m.iasZoneAlarm({
                zoneType: "generic",
                zoneAttributes: ["alarm_1", "alarm_2"],
                description: "alarm_1: break-in (magnet removed while closed), alarm_2: vibration above vibration_limit",
            }),
            m.enumLookup({
                name: "opening_state",
                cluster: "genMultistateInput",
                attribute: "presentValue",
                description: "Opening state, *_estimated: light barrier blinded, position estimated from accelerometer and magnet",
                lookup: {closed: 0, open: 1, tilted: 2, unknown: 3, closed_estimated: 4, open_estimated: 5, tilted_estimated: 6},
                access: "STATE_GET",
                reporting: {min: 0, max: 120, change: 0},
            }),
            m.numeric({
                name: "vibration",
                cluster: "genAnalogInput",
                attribute: "presentValue",
                description: "Last vibration event magnitude",
                valueMin: 0,
                valueMax: 100,
                access: "STATE_GET",
                reporting: {min: 0, max: 120, change: 0},
            }),
            m.binary({
                name: "setup",
                endpointName: "mode",
                cluster: "genBinaryInput",
                attribute: "presentValue",
                description: "Device is in setup mode (higher poll frequency)",
                valueOn: [true, 1],
                valueOff: [false, 0],
                access: "STATE_GET",
                reporting: {min: 0, max: 120, change: 0},
            }),
            m.binary({
                name: "magnetic",
                endpointName: "status",
                cluster: "genBinaryInput",
                attribute: "presentValue",
                description: "Magnetic sensor (window-closed reed switch)",
                valueOn: [true, 1],
                valueOff: [false, 0],
                access: "STATE_GET",
                reporting: {min: 0, max: 120, change: 0},
            }),
            m.numeric<"senoroAlarmCfg", SenoroAlarmCfg>({
                name: "alarm_siren_duration",
                cluster: "senoroAlarmCfg",
                attribute: "sirenDuration",
                description: "Alarm siren duration (0 = off, 5..120 s)",
                valueMin: 0,
                valueMax: 120,
                unit: "s",
                entityCategory: "config",
            }),
            m.numeric<"senoroAlarmCfg", SenoroAlarmCfg>({
                name: "alarm_duration",
                cluster: "senoroAlarmCfg",
                attribute: "alarmDuration",
                description: "Alarm state hold duration",
                valueMin: 0,
                valueMax: 600,
                unit: "s",
                entityCategory: "config",
            }),
            m.numeric<"senoroAlarmCfg", SenoroAlarmCfg>({
                name: "vibration_siren_duration",
                cluster: "senoroAlarmCfg",
                attribute: "shockSirenDuration",
                description: "Vibration siren duration (0 = off, 5..120 s)",
                valueMin: 0,
                valueMax: 120,
                unit: "s",
                entityCategory: "config",
            }),
            m.numeric<"senoroAlarmCfg", SenoroAlarmCfg>({
                name: "vibration_alarm_duration",
                cluster: "senoroAlarmCfg",
                attribute: "shockDuration",
                description: "Vibration alarm state hold duration",
                valueMin: 0,
                valueMax: 600,
                unit: "s",
                entityCategory: "config",
            }),
            m.binary<"senoroWindowCfg", SenoroWindowCfg>({
                name: "close_signal",
                cluster: "senoroWindowCfg",
                attribute: "windowClosedSignal",
                description: "Beep when the window is closed",
                valueOn: [true, 1],
                valueOff: [false, 0],
                entityCategory: "config",
                reporting: {min: 0, max: 3600, change: 0},
            }),
            m.numeric<"senoroVibrationCfg", SenoroVibrationCfg>({
                name: "vibration_limit",
                cluster: "senoroVibrationCfg",
                attribute: "vibrationLimit",
                description: "Vibration alarm threshold (0 = off, 30..100)",
                valueMin: 0,
                valueMax: 100,
                entityCategory: "config",
            }),
            m.enumLookup<"senoroAlarmAck", SenoroAlarmAck>({
                name: "alarm_ack",
                lookup: {ack: 1},
                cluster: "senoroAlarmAck",
                attribute: "alarmAck",
                description: "Acknowledge / silence the currently active alarm",
                access: "SET",
            }),
        ],
        ota: true,
    },
];
