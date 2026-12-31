import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_6ewjlefg"]),
        model: "BVRF-L001",
        vendor: "Beca",
        description: "VRF/VRV central air-conditioning thermostat",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.binary("state", ea.STATE_SET, "ON", "OFF").withDescription("Turn the thermostat on or off independently of the operating mode"),
            e
                .climate()
                .withSystemMode(["cool", "heat", "fan_only", "dry"], ea.STATE_SET)
                .withFanMode(["auto", "low", "medium", "high"], ea.STATE_SET)
                .withSetpoint("current_heating_setpoint", 16, 32, 1, ea.STATE_SET)
                .withLocalTemperature(ea.STATE),
            e.child_lock(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.onOff],
                [
                    2,
                    "system_mode",
                    tuya.valueConverterBasic.lookup({
                        cool: tuya.enum(0),
                        heat: tuya.enum(1),
                        fan_only: tuya.enum(2),
                        dry: tuya.enum(3),
                    }),
                ],
                [
                    16,
                    "current_heating_setpoint",
                    {
                        from: (value: number) => value / 10,
                        to: (value: number) => {
                            if (!Number.isInteger(value) || value < 16 || value > 32) {
                                throw new Error(`current_heating_setpoint must be an integer from 16 to 32 °C: ${value}`);
                            }
                            return value * 10;
                        },
                    },
                ],
                [24, "local_temperature", tuya.valueConverter.divideBy10FromOnly],
                [40, "child_lock", tuya.valueConverter.lockUnlock],
                [
                    49,
                    "fan_mode",
                    tuya.valueConverterBasic.lookup({
                        auto: tuya.enum(0),
                        low: tuya.enum(1),
                        medium: tuya.enum(2),
                        high: tuya.enum(3),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_kejkymo4"]),
        model: "BVRF-C001-ZB",
        vendor: "Beca",
        description: "VRF/VRV central air-conditioning thermostat",
        extend: [
            tuya.modernExtend.tuyaBase({dp: true, queryOnDeviceAnnounce: true, timeStart: "1970", forceTimeUpdates: true}),
            m.customTimeResponse("2000_LOCAL"),
        ],
        exposes: [
            e.binary("state", ea.STATE_SET, "ON", "OFF").withDescription("Turn the thermostat on or off independently of the operating mode"),
            e
                .climate()
                .withSystemMode(["cool", "heat", "fan_only", "dry"], ea.STATE_SET)
                .withFanMode(["auto", "low", "medium", "high"], ea.STATE_SET)
                .withSetpoint("current_heating_setpoint", 16, 32, 0.5, ea.STATE_SET)
                .withLocalTemperature(ea.STATE),
            e
                .numeric("local_temperature_calibration", ea.STATE_SET)
                .withValueMin(-9)
                .withValueMax(9)
                .withValueStep(1)
                .withUnit("°C")
                .withDescription("Temperature sensor calibration")
                .withCategory("config"),
            e.child_lock(),
            e
                .numeric("brightness", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(8)
                .withValueStep(1)
                .withDescription("Standby display brightness")
                .withCategory("config"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.onOff],
                [
                    2,
                    "system_mode",
                    tuya.valueConverterBasic.lookup({
                        cool: tuya.enum(0),
                        heat: tuya.enum(1),
                        fan_only: tuya.enum(2),
                        dry: tuya.enum(3),
                    }),
                ],
                [
                    16,
                    "current_heating_setpoint",
                    {
                        from: (value: number) => value / 10,
                        to: (value: number) => {
                            if (!Number.isInteger(value * 2) || value < 16 || value > 32) {
                                throw new Error(`current_heating_setpoint must be from 16 to 32 °C in 0.5 °C steps: ${value}`);
                            }
                            return value * 10;
                        },
                    },
                ],
                [24, "local_temperature", tuya.valueConverter.divideBy10FromOnly],
                [
                    27,
                    "local_temperature_calibration",
                    {
                        from: (value: number) => value | 0,
                        to: (value: number) => {
                            if (!Number.isInteger(value) || value < -9 || value > 9) {
                                throw new Error(`Temperature calibration must be an integer from -9 to 9: ${value}`);
                            }
                            return value;
                        },
                    },
                ],
                [40, "child_lock", tuya.valueConverter.lockUnlock],
                [
                    49,
                    "fan_mode",
                    tuya.valueConverterBasic.lookup({
                        auto: tuya.enum(0),
                        low: tuya.enum(1),
                        medium: tuya.enum(2),
                        high: tuya.enum(3),
                    }),
                ],
                [
                    113,
                    "brightness",
                    {
                        from: (value: number) => value,
                        to: (value: number) => {
                            if (!Number.isInteger(value) || value < 0 || value > 8) {
                                throw new Error(`Brightness must be an integer from 0 to 8: ${value}`);
                            }
                            return value;
                        },
                    },
                ],
            ],
        },
    },
];
