import {createHash} from "node:crypto";
import type {Types as ZHTypes} from "zigbee-herdsman";
import {Zcl} from "zigbee-herdsman";
import type {Cluster} from "zigbee-herdsman/dist/zspec/zcl/definition/tstype";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Expose, Fz, KeyValue, ModernExtend, Option, Reporting, Tz, Zh} from "../lib/types";
import {getFromLookup, isEndpoint} from "../lib/utils";

const NS = "zhc:yale";
const e = exposes.presets;
const ea = exposes.access;

interface ManuSpecificAssaDoorLock {
    attributes: {
        /** ID=0x0012 | type=UINT8 | write=true | max=255 */
        autoLockTime: number;
        /** ID=0x0013 | type=UINT8 | write=true | max=255 */
        wrongCodeAttempts: number;
        /** ID=0x0014 | type=UINT8 | write=true | max=255 */
        shutdownTime: number;
        /** ID=0x0015 | type=UINT8 | write=true | max=255 */
        batteryLevel: number;
        /** ID=0x0016 | type=UINT8 | write=true | max=255 */
        insideEscutcheonLED: number;
        /** ID=0x0017 | type=UINT8 | write=true | max=255 */
        volume: number;
        /** ID=0x0018 | type=UINT8 | write=true | max=255 */
        lockMode: number;
        /** ID=0x0019 | type=UINT8 | write=true | max=255 */
        language: number;
        /** ID=0x001a | type=BOOLEAN | write=true */
        allCodesLockout: number;
        /** ID=0x001b | type=BOOLEAN | write=true */
        oneTouchLocking: number;
        /** ID=0x001c | type=BOOLEAN | write=true */
        privacyButtonSetting: number;
        /** ID=0x0021 | type=UINT16 | write=true | max=65535 */
        numberLogRecordsSupported: number;
        /** ID=0x0030 | type=UINT8 | write=true | max=255 */
        numberPinsSupported: number;
        /** ID=0x0040 | type=UINT8 | write=true | max=255 */
        numberScheduleSlotsPerUser: number;
        /** ID=0x0050 | type=UINT8 | write=true | max=255 */
        alarmMask: number;
    };
    commands: {
        /** ID=0x10 | response=0 */
        getLockStatus: Record<string, never>;
        /** ID=0x12 */
        getBatteryLevel: Record<string, never>;
        /** ID=0x13 */
        setRFLockoutTime: Record<string, never>;
        /** ID=0x30 */
        userCodeSet: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x31 */
        userCodeGet: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x32 */
        userCodeClear: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x33 */
        clearAllUserCodes: Record<string, never>;
        /** ID=0x34 */
        setUserCodeStatus: Record<string, never>;
        /** ID=0x35 */
        getUserCodeStatus: Record<string, never>;
        /** ID=0x36 */
        getLastUserIdEntered: Record<string, never>;
        /** ID=0x37 */
        userAdded: Record<string, never>;
        /** ID=0x38 */
        userDeleted: Record<string, never>;
        /** ID=0x40 */
        setScheduleSlot: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x41 */
        getScheduleSlot: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x42 */
        setScheduleSlotStatus: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x60 | response=1 */
        reflash: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x61 | response=2 */
        reflashData: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x62 | response=3 */
        reflashStatus: {
            /** type=CHAR_STR */
            payload: string;
        };
        /** ID=0x90 */
        getReflashLock: Record<string, never>;
        /** ID=0xa0 */
        getHistory: Record<string, never>;
        /** ID=0xa1 */
        getLogin: Record<string, never>;
        /** ID=0xa2 */
        getUser: Record<string, never>;
        /** ID=0xa3 */
        getUsers: Record<string, never>;
        /** ID=0xb0 */
        getMandatoryAttributes: Record<string, never>;
        /** ID=0xb1 */
        readAttribute: Record<string, never>;
        /** ID=0xb2 */
        writeAttribute: Record<string, never>;
        /** ID=0xb3 */
        configureReporting: Record<string, never>;
        /** ID=0xb4 */
        getBasicClusterAttributes: Record<string, never>;
    };
    commandResponses: {
        /** ID=0x00 */
        getLockStatusRsp: {
            /** type=UINT8 | max=255 */
            status: number;
        };
        /** ID=0x01 */
        reflashRsp: {
            /** type=UINT8 | max=255 */
            status: number;
        };
        /** ID=0x02 */
        reflashDataRsp: {
            /** type=UINT8 | max=255 */
            status: number;
        };
        /** ID=0x03 */
        reflashStatusRsp: {
            /** type=UINT8 | max=255 */
            status: number;
        };
    };
}

const lockExtend = (meta = {}, lockStateOptions: Reporting.Override | false = null, binds = ["closuresDoorLock", "genPowerCfg"]): ModernExtend => {
    return {
        fromZigbee: [
            fz.lock,
            fz.battery,
            fz.lock_operation_event,
            fz.lock_programming_event,
            fz.lock_pin_code_response,
            fz.lock_user_status_response,
        ],
        toZigbee: [tz.lock, tz.pincode_lock, tz.lock_userstatus, tz.lock_auto_relock_time, tz.lock_sound_volume],
        meta: {pinCodeCount: 250, ...meta},
        exposes: [
            e.lock(),
            e.battery(),
            e.pincode(),
            e.lock_action(),
            e.lock_action_source_name(),
            e.lock_action_user(),
            e.auto_relock_time().withValueMin(0).withValueMax(3600),
            e.sound_volume(),
            e.battery_low(),
        ],
        configure: [
            async (device, coordinatorEndpoint) => {
                const endpoint = device.getEndpoint(1);
                await reporting.bind(endpoint, coordinatorEndpoint, binds);
                if (lockStateOptions !== false) {
                    await reporting.lockState(endpoint, lockStateOptions);
                }
                await reporting.batteryPercentageRemaining(endpoint);
                try {
                    await reporting.batteryAlarmState(endpoint);
                } catch {
                    // Fails for some: https://github.com/Koenkk/zigbee-herdsman-converters/pull/5414
                }
            },
        ],
        isModernExtend: true,
    };
};

const yaleExtend = {
    addManuSpecificAssaDoorLockCluster: () =>
        m.deviceAddCustomCluster("manuSpecificAssaDoorLock", {
            name: "manuSpecificAssaDoorLock",
            ID: 0xfc00,
            attributes: {
                autoLockTime: {name: "autoLockTime", ID: 0x0012, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                wrongCodeAttempts: {name: "wrongCodeAttempts", ID: 0x0013, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                shutdownTime: {name: "shutdownTime", ID: 0x0014, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                batteryLevel: {name: "batteryLevel", ID: 0x0015, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                insideEscutcheonLED: {name: "insideEscutcheonLED", ID: 0x0016, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                volume: {name: "volume", ID: 0x0017, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                lockMode: {name: "lockMode", ID: 0x0018, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                language: {name: "language", ID: 0x0019, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                allCodesLockout: {name: "allCodesLockout", ID: 0x001a, type: Zcl.DataType.BOOLEAN, write: true},
                oneTouchLocking: {name: "oneTouchLocking", ID: 0x001b, type: Zcl.DataType.BOOLEAN, write: true},
                privacyButtonSetting: {name: "privacyButtonSetting", ID: 0x001c, type: Zcl.DataType.BOOLEAN, write: true},
                /* enableLogging: {ID: 0x0020, type: Zcl.DataType.BOOLEAN, write: true},*/ // marked in C4 driver as not supported
                numberLogRecordsSupported: {name: "numberLogRecordsSupported", ID: 0x0021, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                numberPinsSupported: {name: "numberPinsSupported", ID: 0x0030, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                numberScheduleSlotsPerUser: {name: "numberScheduleSlotsPerUser", ID: 0x0040, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                alarmMask: {name: "alarmMask", ID: 0x0050, type: Zcl.DataType.UINT8, write: true, max: 0xff},
            },
            commands: {
                getLockStatus: {name: "getLockStatus", ID: 0x10, response: 0, parameters: []},
                getBatteryLevel: {name: "getBatteryLevel", ID: 0x12, parameters: []},
                setRFLockoutTime: {name: "setRFLockoutTime", ID: 0x13, parameters: []},
                /* getLogRecord: {ID: 0x20,
                    parameters: [],
                },*/ // marked in C4 driver as not supported
                userCodeSet: {
                    name: "userCodeSet",
                    ID: 0x30,
                    parameters: [
                        // bit pack ("bbb", slot, status, pinLength) .. pin
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                userCodeGet: {
                    name: "userCodeGet",
                    ID: 0x31,
                    parameters: [
                        // bit pack ("b", slot)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                userCodeClear: {
                    name: "userCodeClear",
                    ID: 0x32,
                    parameters: [
                        // bit pack ("b", slot)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                clearAllUserCodes: {name: "clearAllUserCodes", ID: 0x33, parameters: []},
                setUserCodeStatus: {name: "setUserCodeStatus", ID: 0x34, parameters: []},
                getUserCodeStatus: {name: "getUserCodeStatus", ID: 0x35, parameters: []},
                getLastUserIdEntered: {name: "getLastUserIdEntered", ID: 0x36, parameters: []},
                userAdded: {name: "userAdded", ID: 0x37, parameters: []},
                userDeleted: {name: "userDeleted", ID: 0x38, parameters: []},
                setScheduleSlot: {
                    name: "setScheduleSlot",
                    ID: 0x40,
                    parameters: [
                        // bit pack ("bbbbbbb", 0, slot, weeklyScheduleNumber, startHour, startMinute, hours, minutes)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                getScheduleSlot: {
                    name: "getScheduleSlot",
                    ID: 0x41,
                    parameters: [
                        // bit pack ("bb", slot, userId)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                setScheduleSlotStatus: {
                    name: "setScheduleSlotStatus",
                    ID: 0x42,
                    parameters: [
                        // bit pack ("bbb", 0, slot, status)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                reflash: {
                    name: "reflash",
                    ID: 0x60,
                    response: 1,
                    parameters: [
                        // bit pack ("bI", version, length)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                reflashData: {
                    name: "reflashData",
                    ID: 0x61,
                    response: 2,
                    parameters: [
                        // bit pack ("IH", segmentId - 1, length) .. string sub (data, start, finish)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                reflashStatus: {
                    name: "reflashStatus",
                    ID: 0x62,
                    response: 3,
                    parameters: [
                        // bit pack ("bI", reflashStatusParameter, 0x00)
                        {name: "payload", type: Zcl.DataType.CHAR_STR},
                    ],
                },
                getReflashLock: {name: "getReflashLock", ID: 0x90, parameters: []},
                getHistory: {name: "getHistory", ID: 0xa0, parameters: []},
                getLogin: {name: "getLogin", ID: 0xa1, parameters: []},
                getUser: {name: "getUser", ID: 0xa2, parameters: []},
                getUsers: {name: "getUsers", ID: 0xa3, parameters: []},
                getMandatoryAttributes: {name: "getMandatoryAttributes", ID: 0xb0, parameters: []},
                readAttribute: {name: "readAttribute", ID: 0xb1, parameters: []},
                writeAttribute: {name: "writeAttribute", ID: 0xb2, parameters: []},
                configureReporting: {name: "configureReporting", ID: 0xb3, parameters: []},
                getBasicClusterAttributes: {name: "getBasicClusterAttributes", ID: 0xb4, parameters: []},
            },
            commandsResponse: {
                getLockStatusRsp: {name: "getLockStatusRsp", ID: 0x00, parameters: [{name: "status", type: Zcl.DataType.UINT8, max: 0xff}]},
                reflashRsp: {name: "reflashRsp", ID: 0x01, parameters: [{name: "status", type: Zcl.DataType.UINT8, max: 0xff}]},
                reflashDataRsp: {name: "reflashDataRsp", ID: 0x02, parameters: [{name: "status", type: Zcl.DataType.UINT8, max: 0xff}]},
                reflashStatusRsp: {name: "reflashStatusRsp", ID: 0x03, parameters: [{name: "status", type: Zcl.DataType.UINT8, max: 0xff}]},
                /* boltStateRsp: {ID: 4,
                    parameters: [
                        {name: 'state', type: Zcl.DataType.UINT8, max: 0xff},
                    ],
                },*/ // C4 driver has this response yet there is no command - maybe a non-specific cluster response?
                /* lockStatusReportRsp: {ID: 5,
                    parameters: [
                        {name: 'status', type: Zcl.DataType.UINT8, max: 0xff},
                    ],
                },*/ // C4 driver has this response yet there is no command - maybe a non-specific cluster response?
                /* handleStateRsp: {ID: 6,
                    parameters: [
                        {name: 'state', type: Zcl.DataType.UINT8, max: 0xff},
                    ],
                },*/ // C4 driver has this response yet there is no command - maybe a non-specific cluster response?
                /* userStatusRsp: {ID: 7,
                    parameters: [
                        {name: 'status', type: Zcl.DataType.UINT8, max: 0xff},
                    ],
                },*/ // C4 driver has this response yet there is no command - maybe a non-specific cluster response?
            },
        }),
};

const fzLocal = {
    c4_alarm: {
        cluster: "genAlarms",
        type: ["commandAlarm"],
        convert: async (model, msg, publish, options, meta) => {
            let result: ZHTypes.KeyValue = {};
            if (msg.data.clusterid === 64512) {
                const alarmcode = msg.data.alarmcode;
                const lookup = {
                    9: {state: "UNLOCKED", lock_state: "not_fully_locked", alarm: "deadbolt_jammed"},
                    18: {action: "keypad_lock", state: "LOCKED", lock_state: "locked"},
                    19: {action: "keypad_unlock", state: "UNLOCKED", lock_state: "unlocked"},
                    21: {action: "manual_lock_key_or_thumbturn", state: "LOCKED", lock_state: "locked"},
                    22: {action: "manual_unlock_key_or_thumbturn", state: "UNLOCKED", lock_state: "unlocked"},
                    24: {action: "lock_module", state: "LOCKED", lock_state: "locked"},
                    25: {action: "unlock_module", state: "UNLOCKED", lock_state: "unlocked"},
                    27: {action: "auto_lock", state: "LOCKED", lock_state: "locked"},
                    32: {action: "manual_lock_touch", state: "LOCKED", lock_state: "locked"},
                    48: {alarm: "lock_reset_to_factory_defaults"},
                    112: {alarm: "master_code_changed"},
                    113: {alarm: "duplicate_pin_code_error"},
                    128: {alarm: "battery_replaced", battery_low: false},
                    129: {alarm: "handing_cycle_completed_right"},
                    130: {alarm: "rf_module_power_cycled"},
                    131: {alarm: "handing_cycle_completed_left"},
                    161: {alarm: "tamper_alarm_keypad_attempts", tamper: true},
                    162: {alarm: "tamper_alarm_front_escutcheon", tamper: true},
                    167: {alarm: "tamper_alarm_low_battery", tamper: true, battery_low: true},
                    168: {alarm: "tamper_alarm_critical_battery", tamper: true, battery_low: true},
                    169: {alarm: "low_battery", battery_low: true},
                };
                result = getFromLookup(alarmcode, lookup);
                // reset tamper and battery_low values as these will not self clear and will also be re-reported by device
                if (!("tamper" in result)) {
                    result.tamper = false;
                }
                if (!("battery_low" in result)) {
                    result.battery_low = false;
                }
            }
            // We need to read the lock attributes as these are not reported by the device
            try {
                await msg.endpoint.read<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock>("manuSpecificAssaDoorLock", ["batteryLevel"]);
            } catch {
                logger.warning("Failed to read lock attributes", NS);
            }
            return result;
        },
    } satisfies Fz.Converter<"genAlarms", undefined, ["commandAlarm"]>,
    c4_assa_lock_attribute: {
        cluster: "manuSpecificAssaDoorLock",
        type: ["readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const data = msg.data;
            const result: ZHTypes.KeyValue = {};
            if (data.autoLockTime) {
                const lookup = {
                    0: "off",
                    30: "30seconds",
                    60: "60seconds",
                    120: "2minutes",
                    180: "3minutes",
                };
                result.auto_lock_time = getFromLookup(data.autoLockTime, lookup);
            }
            if (data.wrongCodeAttempts) {
                result.wrong_code_attempts = data.wrongCodeAttempts;
            }
            if (data.shutdownTime) {
                result.shutdown_time = data.shutdownTime;
            }
            if (data.batteryLevel) {
                result.battery = data.batteryLevel;
                result.battery_low = data.batteryLevel <= 15;
            }
            if (data.insideEscutcheonLED) {
                result.inside_escutcheon_led = data.insideEscutcheonLED === 1;
            }
            if (data.volume) {
                const lookup = {
                    1: "silent",
                    2: "low",
                    3: "high",
                };
                result.volume = getFromLookup(data.volume, lookup);
            }
            if (data.lockMode) {
                const lookup = {
                    0: "normal",
                    1: "vacation",
                    2: "privacy",
                };
                result.lock_mode = getFromLookup(data.lockMode, lookup);
            }
            if (data.language) {
                const lookup = {
                    1: "english",
                    2: "spanish",
                    3: "french",
                };
                result.lock_mode = getFromLookup(data.language, lookup);
            }
            if (data.allCodesLockout) {
                result.all_codes_lockout = data.allCodesLockout;
            }
            if (data.oneTouchLocking) {
                result.one_touch_locking = data.oneTouchLocking;
            }
            if (data.privacyButtonSetting) {
                result.privacy_button = data.privacyButtonSetting;
            }
            if (data.numberLogRecordsSupported) {
                result.number_log_records_supported = data.numberLogRecordsSupported;
            }
            if (data.numberPinsSupported) {
                result.number_pins_supported = data.numberPinsSupported;
            }
            if (data.numberScheduleSlotsPerUser) {
                result.number_schedule_slots_per_user = data.numberScheduleSlotsPerUser;
            }
            if (data.alarmMask) {
                result.alarm_mask = data.alarmMask;
            }
            return result;
        },
    } satisfies Fz.Converter<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock, ["readResponse"]>,
    c4_lock_operation_event: {
        cluster: "genAlarms",
        type: ["commandAlarm"],
        convert: async (model, msg, publish, options, meta) => {
            let result: ZHTypes.KeyValue = {};
            if (msg.data.clusterid === 64512) {
                const alarmcode = msg.data.alarmcode;
                const lookup = {
                    9: {action: "error_jammed", state: "UNLOCK", lock_state: "not_fully_locked"},
                    21: {action: "manual_lock", state: "LOCK", lock_state: "locked"},
                    22: {action: "manual_unlock", state: "UNLOCK", lock_state: "unlocked"},
                    24: {action: "lock", state: "LOCK", lock_state: "locked"},
                    25: {action: "unlock", state: "UNLOCK", lock_state: "unlocked"},
                    27: {action: "auto_lock", state: "LOCK", lock_state: "locked"},
                };
                if (!(alarmcode in lookup)) {
                    result.action = "unknown";
                    logger.warning(`Unrecognized Operation Event (${alarmcode})`, NS);
                    // We need to read the lock state as the alarm code is unknown
                    try {
                        await msg.endpoint.read("closuresDoorLock", ["lockState"]);
                    } catch {
                        logger.warning("Failed to read lock state", NS);
                    }
                } else {
                    result = getFromLookup(alarmcode, lookup);
                }
            }
            return result;
        },
    } satisfies Fz.Converter<"genAlarms", undefined, ["commandAlarm"]>,
    ymc_action: {
        cluster: "closuresDoorLock",
        type: ["raw"],
        convert: (model, msg, publish, options, meta) => {
            const actionLookup: {[key: number]: string} = {
                0: "password_unlock",
                1: "unlock",
                2: "auto_lock",
                3: "rfid_unlock",
                4: "fingerprint_unlock",
                5: "unlock_failure_invalid_pin_or_id",
                6: "unlock_failure_invalid_schedule",
                7: "one_touch_lock",
                8: "key_lock",
                9: "key_unlock",
                10: "auto_lock",
                11: "schedule_lock",
                12: "schedule_unlock",
                13: "manual_lock",
                14: "manual_unlock",
                15: "non_access_user_operational_event",
            };
            // NOTE: do NOT derive state/lock_state from operation events here. These
            // devices report lockState via attributeReport on real bolt movement, and
            // operation events can arrive without the bolt moving (or with codes that
            // differ per firmware generation), which caused phantom unlocks in HA.
            return {
                action: actionLookup[msg.data[3]] ?? "unknown",
                action_source_user: msg.data[5],
            };
        },
    } satisfies Fz.Converter<"closuresDoorLock", undefined, ["raw"]>,
    solis_action: {
        cluster: "closuresDoorLock",
        type: ["raw"],
        convert: (model, msg, publish, options, meta) => {
            // The Solis (SOLIS01) sends the standard ZCL operation event notification
            // (command 0x20) in a frame that fails ZCL parsing, so it lands here raw.
            // Field layout follows the ZCL spec (validated against live frames):
            //   data[3] = operation event source (0 keypad / 1 rf / 2 manual / 3 rfid / 4 indeterminate)
            //   data[4] = operation event code (same table as fz.lock_operation_event)
            //   data[5..6] = user id (uint16 LE)
            // data[3] is the SOURCE, not the action code — decoding it as the action
            // (as ymc_action does) misreports events, e.g. a real manual unlock
            // (source=2, code=2) came out as "auto_lock".
            const eventLookup: {[key: number]: string} = {
                0: "unknown",
                1: "lock",
                2: "unlock",
                3: "lock_failure_invalid_pin_or_id",
                4: "lock_failure_invalid_schedule",
                5: "unlock_failure_invalid_pin_or_id",
                6: "unlock_failure_invalid_schedule",
                7: "one_touch_lock",
                8: "key_lock",
                9: "key_unlock",
                10: "auto_lock",
                11: "schedule_lock",
                12: "schedule_unlock",
                13: "manual_lock",
                14: "manual_unlock",
                15: "non_access_user_operational_event",
            };
            const sourceLookup: {[key: number]: string} = {
                0: "keypad",
                1: "rf",
                2: "manual",
                3: "rfid",
                4: "indeterminate",
            };
            const source = msg.data[3];
            const code = msg.data[4];
            // No state/lock_state here on purpose: the Solis reports lockState via
            // attributeReport within the same second of a real operation, and it also
            // emits operation events while the bolt does not move (e.g. right after a
            // reboot), so deriving state from events causes phantom unlocks.
            return {
                action: eventLookup[code] ?? `unknown_${code}`,
                action_source_name: sourceLookup[source] ?? `unknown_${source}`,
                action_user: msg.data[5] | (msg.data[6] << 8),
            };
        },
    } satisfies Fz.Converter<"closuresDoorLock", undefined, ["raw"]>,
    lia_action: {
        cluster: "closuresDoorLock",
        type: ["raw"],
        convert: (model, msg, publish, options, meta) => {
            // The Lia sends the standard ZCL operation event notification (command 0x20)
            // in a frame that fails ZCL parsing, so it lands here raw (same issue as the
            // Solis above). Field layout follows the ZCL spec:
            //   data[3] = operation event source
            //   data[4] = operation event code (same table as fz.lock_operation_event)
            //   data[5..6] = user id (uint16 LE)
            // Verified against a real device exercising all 4 unlock methods: keypad
            // (source=0), HA/remote unlock (source=1), manual thumbturn (source=2) and
            // fingerprint (source=4). The ZCL spec labels source 4 "indeterminate", but
            // on this device it is reported specifically for fingerprint unlocks.
            // action_source is included (in addition to action_source_name) to match the
            // shape of fz.lock_operation_event, used when the frame does parse as ZCL.
            const eventLookup: {[key: number]: string} = {
                0: "unknown",
                1: "lock",
                2: "unlock",
                3: "lock_failure_invalid_pin_or_id",
                4: "lock_failure_invalid_schedule",
                5: "unlock_failure_invalid_pin_or_id",
                6: "unlock_failure_invalid_schedule",
                7: "one_touch_lock",
                8: "key_lock",
                9: "key_unlock",
                10: "auto_lock",
                11: "schedule_lock",
                12: "schedule_unlock",
                13: "manual_lock",
                14: "manual_unlock",
                15: "non_access_user_operational_event",
            };
            const sourceLookup: {[key: number]: string} = {
                0: "keypad",
                1: "rf",
                2: "manual",
                3: "rfid",
                4: "fingerprint",
            };
            const source = msg.data[3];
            const code = msg.data[4];
            return {
                action: eventLookup[code] ?? `unknown_${code}`,
                action_source: source,
                action_source_name: sourceLookup[source] ?? `unknown_${source}`,
                action_user: msg.data[5] | (msg.data[6] << 8),
            };
        },
    } satisfies Fz.Converter<"closuresDoorLock", undefined, ["raw"]>,
};

const tzLocal = {
    auto_lock_time: {
        key: ["auto_lock_time"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {
                off: 0,
                "30seconds": 30,
                "60seconds": 60,
                "2minutes": 120,
                "3minutes": 180,
            };
            await entity.write<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock>(
                "manuSpecificAssaDoorLock",
                {autoLockTime: getFromLookup(value, lookup)},
                {disableDefaultResponse: true},
            );
            return {state: {auto_lock_time: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock>("manuSpecificAssaDoorLock", ["autoLockTime"]);
        },
    } satisfies Tz.Converter,
    volume: {
        key: ["volume"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = {
                silent: 1,
                low: 2,
                high: 3,
            };
            await entity.write<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock>(
                "manuSpecificAssaDoorLock",
                {volume: getFromLookup(value, lookup)},
                {disableDefaultResponse: true},
            );
            return {state: {volume: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock>("manuSpecificAssaDoorLock", ["volume"]);
        },
    } satisfies Tz.Converter,
};

// 0x25 and 0xFE exist in both directions; the frame control direction bit selects the map.
interface ManuSpecificDoormanEacc {
    attributes: never;
    commands: {
        /** 0x01 | one byte: userID & 0xff */
        datekDeleteUser: {payload: Buffer};
        /** 0x25 | 17 bytes: slot, 0x00, three packed code bytes, 12 x 0xff */
        integrationModeActivation: {payload: Buffer};
        /** 0xfc | one byte: parameter id */
        getConfigurationParameter: {payload: Buffer};
        /** 0xfd | two bytes: parameter id, value */
        setConfigurationParameter: {payload: Buffer};
        /** 0xfe | 32 bytes: SHA256(challenge || BE16(module nwk) || enable key) */
        authResponse: {payload: Buffer};
    };
    commandResponses: {
        /** 0x19 | statusBits, errorCode, parameterId, value */
        paramRsp: {statusBits: number; errorCode: number; parameterId: number; value: number};
        /** 0x1b | versions are packed BCD, productCode is a table index */
        productData: {
            statusBits: number;
            errorCode: number;
            firmwareVersion: number;
            productCode: number;
            hardwareVersion: number;
            apiVersion: number;
        };
        /** 0x25 | two bytes, no decoded meaning */
        integrationModeAct: {ignored: number; integrationState: number};
        /** 0x30 | statusBits, errorCode, alarmType, alarmLevel */
        alarmReport: {statusBits: number; errorCode: number; alarmType: number; alarmLevel: number};
        /** 0x31 | statusBits, errorCode, slot */
        userAdded: {statusBits: number; errorCode: number; slot: number};
        /** 0x32 | statusBits, errorCode, slot */
        userRemoved: {statusBits: number; errorCode: number; slot: number};
        /** 0x3b | no data bytes */
        sessionEstablished: Record<string, never>;
        /** 0xfe | 16 PRNG bytes */
        challenge: {payload: Buffer};
    };
}

type DoormanCommand = keyof ManuSpecificDoormanEacc["commands"];

interface DoormanParam {
    id: number;
    min: number;
    max: number;
    values?: number[];
    /** Set for a binary expose: the wire value that means true. */
    onValue?: number;
    readOnly?: boolean;
}

interface DoormanChallenge {
    challenge: Buffer;
    nwk: number;
    receivedAt: number;
    answeredAt?: number;
}

type DoorLockCommand = Parameters<Zh.Endpoint["zclCommand"]>[1];

const doorman = {
    clusterName: "manuSpecificDoormanEacc",
    // Under the ~60 s interval between challenges, so a cached challenge never outlives the next one.
    challengeTtl: 55,
    // The lock never sends the default response these commands declare, so the wait is disabled for them.
    doorLockOptions: {disableDefaultResponse: true, disableResponse: true},
    // Module enable keys by build: EVA units ship the first, FutureHome-flashed units the second.
    enableKeys: {
        eva: "D7A532FA1DA83B937B9FDD1C899EA763DE2407704DE9DD447024FA9EA73FE484",
        futurehome: "101112131404050607081a1b1c1d15161718191e1f00010203090a0b0c0d0e0f",
    } as {[build: string]: string},

    statusBits: {broken: 0x02, boltOut: 0x04, secureOn: 0x08, autolock: 0x20, threeMinLock: 0x40, batteryLow: 0x80},

    alarms: {
        [0x09]: "jammed",
        [0x12]: "keypad_lock",
        [0x13]: "keypad_unlock",
        [0x15]: "manual_lock",
        [0x16]: "manual_unlock",
        [0x18]: "rf_lock",
        [0x19]: "rf_unlock",
        [0x1b]: "auto_relock_complete",
        [0x20]: "tag_lock",
        [0x21]: "tag_unlock",
        [0x24]: "long_pressed",
        [0x25]: "user_blocked",
        [0x26]: "user_enabled",
        [0x27]: "bad_float_id",
        [0x28]: "failed_to_lock",
        [0x29]: "lever_pressed",
        [0x2a]: "hook_bolt_change",
        [0xa7]: "replace_now",
        [0xb1]: "door_comm_error",
    } as {[type: number]: string},

    levelAlarms: {
        [0x23]: {0: "door_opened", 1: "door_closed"},
        [0x2b]: {1: "alarm_mode_home", 2: "alarm_mode_away"},
        [0xa1]: {
            1: "tamper_invalid_code",
            2: "tamper_cover_removed",
            3: "tamper_force_open",
            4: "3min_lock_cleared",
            5: "alert_cleared",
            6: "alert_home",
            7: "alert_away",
        },
    } as {[type: number]: {[level: number]: string}},

    levelFallbacks: {[0x23]: "door_invalid", [0x2b]: "alarm_mode_invalid", [0xa1]: "tamper_unknown"} as {[type: number]: string},

    get actions(): string[] {
        return [
            ...Object.values(doorman.alarms),
            ...Object.values(doorman.levelAlarms).flatMap((labels) => Object.values(labels)),
            ...Object.values(doorman.levelFallbacks),
            "unknown",
        ];
    },

    lockAlarms: [0x12, 0x15, 0x18, 0x1b, 0x20],

    unlockAlarms: [0x13, 0x16, 0x19, 0x21],

    // 0xB1/0xB3/0xB4 arrive together every ~66 s: the module's link heartbeat to the lock.
    linkStatus: [0xb1, 0xb3, 0xb4],

    productCodes: {[0x02]: "V2x", [0x03]: "V2xFinland", [0x58]: "L3"} as {[code: number]: string},

    params: {
        silent_mode: {id: 0x01, min: 1, max: 3, values: [1, 2, 3]},
        auto_relock: {id: 0x02, min: 0x00, max: 0xff, values: [0x00, 0xff], onValue: 0xff},
        language: {id: 0x05, min: 1, max: 6, values: [1, 4, 5, 6]},
        arm_hold_time: {id: 0x10, min: 10, max: 200},
        alarm_mode: {id: 0x11, min: 0, max: 2, values: [0, 1, 2]},
        part_alarm_enabled: {id: 0x12, min: 0, max: 1, values: [0, 1], onValue: 1},
        user_code_blocking: {id: 0x13, min: 0, max: 1, values: [0, 1], readOnly: true},
    } as {[name: string]: DoormanParam},

    number: (value: unknown): number =>
        typeof value === "string" && /^\d+$/.test(value) ? Number(value) : typeof value === "number" ? value : Number.NaN,

    slot: (value: unknown, max: number, what: string): number => {
        const slot = doorman.number(value);
        if (!Number.isInteger(slot) || slot < 0 || slot > max) throw new Error(`${what} must be an integer 0..${max}`);
        return slot;
    },

    // The status bits are an alarm snapshot: they can read 0 while the bolt is locked and the door closed.
    status: (bits: number): KeyValue => ({
        doorman_status_bits: bits,
        broken: (bits & doorman.statusBits.broken) !== 0,
        bolt_out: (bits & doorman.statusBits.boltOut) !== 0,
        secure_on: (bits & doorman.statusBits.secureOn) !== 0,
        autolock: (bits & doorman.statusBits.autolock) !== 0,
        "3minlock": (bits & doorman.statusBits.threeMinLock) !== 0,
        battery_low: (bits & doorman.statusBits.batteryLow) !== 0,
    }),

    action: (type: number, level: number): string => doorman.levelAlarms[type]?.[level] ?? doorman.levelFallbacks[type] ?? doorman.alarms[type],

    alarmState: (type: number, level: number): KeyValue => {
        if (doorman.lockAlarms.includes(type)) return {state: "LOCK", lock_state: "locked"};
        if (doorman.unlockAlarms.includes(type)) return {state: "UNLOCK", lock_state: "unlocked"};
        if (type === 0x23) return {door_state: level === 0 ? "open" : level === 1 ? "closed" : "error_jammed"};
        if (type === 0x09 && level === 0) return {door_state: "error_jammed"};
        if (type === 0xa1 && level === 3) return {door_state: "error_forced_open"};
        return {};
    },

    product: (code: number) => doorman.productCodes[code] ?? `Unknown(0x${code.toString(16).padStart(2, "0")})`,

    bcd: (value: number): string => (value >> 4 <= 9 && (value & 0x0f) <= 9 ? `${value >> 4}.${value & 0x0f}` : undefined),

    paramName: (id: number): string => Object.keys(doorman.params).find((name) => doorman.params[name].id === id),

    // The module drops a refused set silently, so values are checked against the same table the lock uses.
    paramCode: (name: string, value: unknown): number => {
        const param = doorman.params[name];
        const numeric = typeof value === "boolean" ? (value ? param.values?.at(-1) : param.values?.at(0)) : doorman.number(value);

        if (!Number.isInteger(numeric) || (param.values && !param.values.includes(numeric)) || numeric < param.min || numeric > param.max) {
            throw new Error(`${name} accepts ${param.values ? param.values.join("/") : `${param.min}..${param.max}`}`);
        }

        return numeric;
    },

    // Binary params publish booleans, the others the wire value.
    paramState: (name: string, value: number): KeyValue => {
        const onValue = doorman.params[name].onValue;
        return {[name]: onValue === undefined ? value : value === onValue};
    },

    packDigits: (code: string, length: 4 | 6, what: string): Buffer => {
        if (code.length !== length || !/^\d+$/.test(code)) throw new Error(`${what} must be ${length} digits`);

        const packed = Buffer.alloc(length / 2);
        for (let i = 0; i < length; i += 2) packed[i / 2] = Number(code[i]) * 0x10 + Number(code[i + 1]);
        return packed;
    },

    packCode: (code: string): Buffer => {
        if (!/^(\d{4}|\d{6})$/.test(code)) throw new Error("pin_code must be 4 or 6 digits");
        return doorman.packDigits(code, code.length as 4 | 6, "pin_code");
    },

    integrationPayload: (slot: number, code: string): Buffer => {
        if (!/^\d{5,6}$/.test(code)) throw new Error("integration code must be 5 or 6 digits");

        // The 0x25 payload carries three code bytes: a 5-digit code ends with an 0xff nibble, "12345" -> 12 34 5f.
        const packed =
            code.length === 6
                ? doorman.packDigits(code, 6, "integration code")
                : Buffer.concat([doorman.packDigits(code.slice(0, 4), 4, "integration code"), Buffer.from([Number(code[4]) * 0x10 + 0x0f])]);
        return Buffer.concat([Buffer.from([slot, 0x00]), packed, Buffer.alloc(12, 0xff)]);
    },

    rfidBytes: (value: string): Buffer => {
        const hex = value.replace(/\s+/g, "");
        if (!/^([0-9a-fA-F]{2})+$/.test(hex) || hex.length > 64) throw new Error("rfid_code must be the tag UID as up to 32 hex bytes");
        return Buffer.from(hex, "hex");
    },

    send: async (endpoint: Zh.Endpoint, command: DoormanCommand, payload: Buffer) => {
        await endpoint.command<typeof doorman.clusterName, DoormanCommand, ManuSpecificDoormanEacc>(
            doorman.clusterName,
            command,
            {payload},
            {
                disableDefaultResponse: true,
            },
        );
    },

    // closuresDoorLock declares pincodevalue as a required OCTET_STR, so the generic command path cannot
    // express the frame the lock accepts: lockDoor/unlockDoor with zero data bytes and no PIN.
    lock: async (endpoint: Zh.Endpoint, state: "LOCK" | "UNLOCK") => {
        const locked = state === "LOCK";
        const command = {ID: locked ? 0x00 : 0x01, name: locked ? "lockDoor" : "unlockDoor", parameters: []} as unknown as DoorLockCommand;
        await endpoint.zclCommand("closuresDoorLock", command, {}, doorman.doorLockOptions, undefined, false, Zcl.FrameType.SPECIFIC);
    },

    target: (entity: Zh.Endpoint | Zh.Group): Zh.Endpoint => {
        if (!isEndpoint(entity)) throw new Error("Yale Doorman converters cannot target a group");
        return entity;
    },

    clearSlot: async (endpoint: Zh.Endpoint, slot: number, command: "clearPinCode" | "clearRfidCode", options: KeyValue) => {
        if (doorman.option(options, "modern_code_clear")) {
            await endpoint.command("closuresDoorLock", command, {userid: slot}, doorman.doorLockOptions);
            return;
        }

        // Legacy DATEK delete: one byte, userID & 0xff.
        await doorman.send(endpoint, "datekDeleteUser", Buffer.from([slot & 0xff]));
    },

    enableKey: (options: KeyValue): Buffer => {
        const value = options?.enable_key == null ? "eva" : String(options.enable_key).trim();
        const key = doorman.enableKeys[value.toLowerCase()] ?? (/^[0-9a-fA-F]{64}$/.test(value) ? value : undefined);
        return key === undefined ? undefined : Buffer.from(key, "hex");
    },

    // The integration code is a lock PIN, so it comes from the device options: that survives a restart
    // without a PIN ever reaching z2m's database.
    integration: (options: KeyValue): {slot: number; code: string} => {
        const slot = doorman.number(options?.integration_slot);
        const code = options?.integration_code == null ? undefined : String(options.integration_code).trim();
        if (!Number.isInteger(slot) || slot < 0 || slot > 19 || !/^\d{5,6}$/.test(code ?? "")) return undefined;
        return {slot, code};
    },

    option: (options: KeyValue, name: string) => options?.[name] === true,

    challenges: new Map<string, DoormanChallenge>(),

    // 0x25 sent, then 0x3B received. What this process has seen, never the module's own state.
    sessions: new Map<string, "requested" | "established">(),

    cacheKey: (device: Zh.Device): string => device.ieeeAddr.toLowerCase(),

    digest: (cached: DoormanChallenge, key: Buffer): Buffer => {
        const nwk = Buffer.alloc(2);
        nwk.writeUInt16BE(cached.nwk);
        return createHash("sha256").update(cached.challenge).update(nwk).update(key).digest();
    },

    answer: async (endpoint: Zh.Endpoint, challenge: DoormanChallenge, options: KeyValue) => {
        const key = doorman.enableKey(options);
        if (!key) return;
        await doorman.send(endpoint, "authResponse", doorman.digest(challenge, key));
        challenge.answeredAt = Date.now();
    },

    gate: (device: Zh.Device, options: KeyValue): KeyValue => {
        const cacheKey = doorman.cacheKey(device);
        const challenge = doorman.challenges.get(cacheKey);

        let gateState = "awaiting_challenge";
        if (!doorman.enableKey(options)) gateState = "enable_key_invalid";
        else if (challenge) gateState = challenge.answeredAt === undefined ? "challenge_cached" : "ack_sent";

        const result: KeyValue = {gate_state: gateState, integration_session: doorman.sessions.get(cacheKey) ?? "inactive"};
        if (challenge) result.challenge_age = Math.max(0, Math.floor((Date.now() - challenge.receivedAt) / 1000));
        return result;
    },

    // Every report the module answers carries the status bits, the error code and the gate fields.
    report: (device: Zh.Device, options: KeyValue, statusBits: number, errorCode: number): KeyValue => ({
        ...doorman.status(statusBits),
        doorman_error_code: errorCode,
        ...doorman.gate(device, options),
    }),

    get clusterDefinition(): Cluster {
        const u8 = (name: string) => ({name, type: Zcl.DataType.UINT8});
        const buffer = (name: string) => ({name, type: Zcl.BuffaloZclDataType.BUFFER});

        return {
            name: doorman.clusterName,
            ID: 0xeacc,
            attributes: {},
            commands: {
                datekDeleteUser: {name: "datekDeleteUser", ID: 0x01, parameters: [buffer("payload")]},
                integrationModeActivation: {name: "integrationModeActivation", ID: 0x25, parameters: [buffer("payload")]},
                getConfigurationParameter: {name: "getConfigurationParameter", ID: 0xfc, parameters: [buffer("payload")]},
                setConfigurationParameter: {name: "setConfigurationParameter", ID: 0xfd, parameters: [buffer("payload")]},
                authResponse: {name: "authResponse", ID: 0xfe, parameters: [buffer("payload")]},
            },
            commandsResponse: {
                paramRsp: {
                    name: "paramRsp",
                    ID: 0x19,
                    parameters: [u8("statusBits"), u8("errorCode"), u8("parameterId"), u8("value")],
                },
                productData: {
                    name: "productData",
                    ID: 0x1b,
                    parameters: [
                        u8("statusBits"),
                        u8("errorCode"),
                        u8("firmwareVersion"),
                        u8("productCode"),
                        u8("hardwareVersion"),
                        u8("apiVersion"),
                    ],
                },
                integrationModeAct: {name: "integrationModeAct", ID: 0x25, parameters: [u8("ignored"), u8("integrationState")]},
                alarmReport: {
                    name: "alarmReport",
                    ID: 0x30,
                    parameters: [u8("statusBits"), u8("errorCode"), u8("alarmType"), u8("alarmLevel")],
                },
                userAdded: {name: "userAdded", ID: 0x31, parameters: [u8("statusBits"), u8("errorCode"), u8("slot")]},
                userRemoved: {name: "userRemoved", ID: 0x32, parameters: [u8("statusBits"), u8("errorCode"), u8("slot")]},
                sessionEstablished: {name: "sessionEstablished", ID: 0x3b, parameters: []},
                challenge: {name: "challenge", ID: 0xfe, parameters: [buffer("payload")]},
            },
        };
    },
};

const doormanFz = {
    alarmReport: {
        cluster: doorman.clusterName,
        type: ["commandAlarmReport"],
        convert: (model, msg, publish, options) => {
            const {alarmLevel, alarmType, errorCode, statusBits} = msg.data;
            const result: KeyValue = {
                ...doorman.report(msg.device, options, statusBits, errorCode),
                doorman_alarm_type: alarmType,
                doorman_alarm_level: alarmLevel,
                ...doorman.alarmState(alarmType, alarmLevel),
            };

            if (alarmType === 0xa7) result.battery_low = true;
            if (alarmType !== 0 && !doorman.linkStatus.includes(alarmType)) result.action = doorman.action(alarmType, alarmLevel) ?? "unknown";
            return result;
        },
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandAlarmReport"]>,
    paramRsp: {
        cluster: doorman.clusterName,
        type: ["commandParamRsp"],
        convert: (model, msg, publish, options) => {
            const {errorCode, parameterId, statusBits, value} = msg.data;
            const name = doorman.paramName(parameterId);
            return {...doorman.report(msg.device, options, statusBits, errorCode), ...(name ? doorman.paramState(name, value) : {})};
        },
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandParamRsp"]>,
    productData: {
        cluster: doorman.clusterName,
        type: ["commandProductData"],
        convert: (model, msg, publish, options) => {
            const {apiVersion, errorCode, firmwareVersion, hardwareVersion, productCode, statusBits} = msg.data;
            const result: KeyValue = {
                ...doorman.report(msg.device, options, statusBits, errorCode),
                doorman_product: doorman.product(productCode),
            };

            const versions = {firmware_version: firmwareVersion, doorman_hardware_version: hardwareVersion, doorman_api_version: apiVersion};
            for (const [name, version] of Object.entries(versions)) {
                const decoded = doorman.bcd(version);
                if (decoded) result[name] = decoded;
            }

            return result;
        },
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandProductData"]>,
    userSlot: {
        cluster: doorman.clusterName,
        type: ["commandUserAdded", "commandUserRemoved"],
        convert: (model, msg, publish, options) => {
            const {errorCode, slot, statusBits} = msg.data;
            return {...doorman.report(msg.device, options, statusBits, errorCode), doorman_last_user_slot: slot};
        },
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandUserAdded", "commandUserRemoved"]>,
    sessionEstablished: {
        cluster: doorman.clusterName,
        type: ["commandSessionEstablished"],
        convert: (model, msg, publish, options) => {
            doorman.sessions.set(doorman.cacheKey(msg.device), "established");

            // A reseat or the module's own RFM reset re-opens the lock session, and the request has to follow
            // it, so the request is re-sent from the device options on every 0x3B.
            const request = doorman.integration(options);
            if (request) {
                void doorman.send(msg.endpoint, "integrationModeActivation", doorman.integrationPayload(request.slot, request.code)).catch(() => {
                    // Best effort: an unreachable module needs the re-send again on its next 0x3B.
                });
            }

            return doorman.gate(msg.device, options);
        },
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandSessionEstablished"]>,
    integrationModeAct: {
        cluster: doorman.clusterName,
        type: ["commandIntegrationModeAct"],
        convert: (model, msg, publish, options) => doorman.gate(msg.device, options),
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandIntegrationModeAct"]>,
    challenge: {
        cluster: doorman.clusterName,
        type: ["commandChallenge"],
        // A converter cannot return a payload and publish at once, so the diagnostics go through publish.
        convert: async (model, msg, publish, options): Promise<void> => {
            const {payload} = msg.data;
            // A digest over anything but 16 bytes is a frame the module rejects, so it is not cached either.
            if (payload.length === 16) {
                const challenge = {challenge: Buffer.from(payload), nwk: msg.device.networkAddress, receivedAt: Date.now()};
                doorman.challenges.set(doorman.cacheKey(msg.device), challenge);

                try {
                    await doorman.answer(msg.endpoint, challenge, options);
                } catch {
                    // asleep or unroutable: gate_state stays challenge_cached and the next challenge arrives in ~60 s
                }
            }

            publish(doorman.gate(msg.device, options));
        },
    } satisfies Fz.Converter<typeof doorman.clusterName, ManuSpecificDoormanEacc, ["commandChallenge"]>,
};

const doormanCodeSlot = (name: "pin_code" | "rfid_code"): Tz.Converter => {
    const setCommand = name === "pin_code" ? "setPinCode" : "setRfidCode";
    const clearCommand = name === "pin_code" ? "clearPinCode" : "clearRfidCode";
    const encode = name === "pin_code" ? doorman.packCode : doorman.rfidBytes;
    const maxSlot = name === "pin_code" ? 9 : 0xff;

    return {
        key: [name],
        convertSet: async (entity, key, value, meta) => {
            const endpoint = doorman.target(entity);
            const params = (value ?? {}) as KeyValue;
            const code = params[name] == null ? "" : String(params[name]);
            // Clearing may address any slot the lock has, including one beyond the pin slot range.
            const slot = doorman.slot(params.user, code === "" ? 0xff : maxSlot, `${name} user`);

            if (code === "") {
                await doorman.clearSlot(endpoint, slot, clearCommand, meta.options);
                return {state: {[name]: {user: slot}}};
            }

            await endpoint.command(
                "closuresDoorLock",
                setCommand,
                {userid: slot, userstatus: 0x01, usertype: 0x00, pincodevalue: encode(code)},
                doorman.doorLockOptions,
            );
            return {state: {[name]: {user: slot}}};
        },
    };
};

const doormanTz = {
    state: {
        key: ["state"],
        convertSet: async (entity, key, value, meta) => {
            const state = String(value).toUpperCase();
            if (state !== "LOCK" && state !== "UNLOCK") throw new Error("state accepts LOCK or UNLOCK");
            await doorman.lock(doorman.target(entity), state);
            return {state: {state}};
        },
        // Reads are swallowed while the gate is closed; the ALL access on `state` still needs a get.
        convertGet: async (entity, key, meta) => {
            await doorman.target(entity).read("closuresDoorLock", ["lockState"]);
        },
    } satisfies Tz.Converter,
    pinCode: doormanCodeSlot("pin_code"),
    rfidCode: doormanCodeSlot("rfid_code"),
    clearAll: {
        key: ["clear_all"],
        convertSet: async (entity, key, value, meta) => {
            if (value !== true) throw new Error("clear_all only accepts true");
            const endpoint = doorman.target(entity);
            await endpoint.command("closuresDoorLock", "clearAllPinCodes", {}, doorman.doorLockOptions);
            await endpoint.command("closuresDoorLock", "clearAllRfidCodes", {}, doorman.doorLockOptions);
        },
    } satisfies Tz.Converter,
    commission: {
        key: ["commission"],
        convertSet: async (entity, key, value, meta) => {
            const endpoint = doorman.target(entity);
            const device = endpoint.getDevice();
            const request = doorman.integration(meta.options);
            if (!request) throw new Error("commission needs the integration_slot (0..19) and integration_code (5 or 6 digits) device options");

            // The module drops the request while its gate is closed, and it only sends a challenge while it is.
            const challenge = doorman.challenges.get(doorman.cacheKey(device));
            const age = challenge && Math.max(0, Math.floor((Date.now() - challenge.receivedAt) / 1000));
            if (challenge && age <= doorman.challengeTtl) await doorman.answer(endpoint, challenge, meta.options);

            await doorman.send(endpoint, "integrationModeActivation", doorman.integrationPayload(request.slot, request.code));
            doorman.sessions.set(doorman.cacheKey(device), "requested");

            return {state: doorman.gate(device, meta.options)};
        },
    } satisfies Tz.Converter,
};

const doormanParam = (name: string): Tz.Converter => {
    const param = doorman.params[name];
    const converter: Tz.Converter = {
        key: [name],
        convertGet: async (entity, key, meta) => {
            await doorman.send(doorman.target(entity), "getConfigurationParameter", Buffer.from([param.id]));
        },
    };

    if (!param.readOnly) {
        converter.convertSet = async (entity, key, value, meta) => {
            const numeric = doorman.paramCode(name, value);
            await doorman.send(doorman.target(entity), "setConfigurationParameter", Buffer.from([param.id, numeric]));
            return {state: doorman.paramState(name, numeric)};
        };
    }

    return converter;
};

const doormanExposes: Expose[] = [
    e.lock(),
    e.door_state(),
    e.action(doorman.actions),
    e.binary("broken", ea.STATE, true, false),
    e.binary("bolt_out", ea.STATE, true, false),
    e.binary("secure_on", ea.STATE, true, false),
    e.binary("autolock", ea.STATE, true, false),
    e.binary("3minlock", ea.STATE, true, false).withLabel("3 min lock"),
    e.battery_low(),
    e.numeric("doorman_status_bits", ea.STATE).withCategory("diagnostic"),
    e.numeric("doorman_error_code", ea.STATE).withCategory("diagnostic"),
    e.numeric("doorman_alarm_type", ea.STATE).withCategory("diagnostic"),
    e.numeric("doorman_alarm_level", ea.STATE).withCategory("diagnostic"),
    e.numeric("doorman_last_user_slot", ea.STATE).withCategory("diagnostic"),
    e.text("doorman_product", ea.STATE).withCategory("diagnostic"),
    e.text("firmware_version", ea.STATE).withCategory("diagnostic"),
    e.text("doorman_hardware_version", ea.STATE).withCategory("diagnostic"),
    e.text("doorman_api_version", ea.STATE).withCategory("diagnostic"),
    e.enum("gate_state", ea.STATE, ["enable_key_invalid", "awaiting_challenge", "challenge_cached", "ack_sent"]).withCategory("diagnostic"),
    e.numeric("challenge_age", ea.STATE).withUnit("s").withCategory("diagnostic"),
    e.enum("integration_session", ea.STATE, ["inactive", "requested", "established"]).withCategory("diagnostic"),
    e.numeric("user_code_blocking", ea.STATE_GET).withCategory("diagnostic"),
    e.enum("silent_mode", ea.ALL, [1, 2, 3]).withDescription("1 quiet, 2 low, 3 high").withCategory("config"),
    e.binary("auto_relock", ea.ALL, true, false).withCategory("config"),
    e.enum("language", ea.ALL, [1, 4, 5, 6]).withDescription("1 English, 4 Danish, 5 Norwegian, 6 Swedish").withCategory("config"),
    e.numeric("arm_hold_time", ea.ALL).withValueMin(10).withValueMax(200).withDescription("Hold time in 100 ms units").withCategory("config"),
    e.enum("alarm_mode", ea.ALL, [0, 1, 2]).withDescription("0 off, 1 home, 2 away").withCategory("config"),
    e
        .binary("part_alarm_enabled", ea.ALL, true, false)
        .withDescription("Part alarm supervision. On, every unlocking entry waits ~9 s for a disarm nobody answers; off, it unlocks immediately.")
        .withCategory("config"),
    e
        .composite("pin_code", "pin_code", ea.SET)
        .withFeature(new exposes.Numeric("user", ea.SET).withValueMin(0).withValueMax(9))
        .withFeature(new exposes.Text("pin_code", ea.SET).withDescription("4 or 6 digit PIN; an empty value clears the slot")),
    e
        .composite("rfid_code", "rfid_code", ea.SET)
        .withFeature(new exposes.Numeric("user", ea.SET).withValueMin(0).withValueMax(255))
        .withFeature(new exposes.Text("rfid_code", ea.SET).withDescription("Tag UID as hex; an empty value clears the slot")),
    e
        .binary("commission", ea.SET, true, false)
        .withDescription(
            "Send the integration request from the integration_slot / integration_code options, answering the module's challenge first when one is cached",
        ),
    e.binary("clear_all", ea.SET, true, false).withDescription("Send clearAllPinCodes 0x08 and clearAllRfidCodes 0x19"),
];

const doormanOptions: Option[] = [
    e
        .text("enable_key", ea.SET)
        .withLabel("Module enable key")
        .withDescription(
            "The module's 32-byte enable key: 64 hex characters, or one of the presets eva / futurehome, default eva. A wrong key only fails the gate, nothing is written to the device.",
        ),
    e
        .numeric("integration_slot", ea.SET)
        .withValueMin(0)
        .withValueMax(19)
        .withLabel("Integration slot")
        .withDescription("Slot the integration code is written to. The code becomes a real user PIN in it."),
    e
        .text("integration_code", ea.SET)
        .withLabel("Integration code")
        .withDescription(
            "5 or 6 digit code written to integration_slot. Held here so a module reseat re-activates without a manual step, and so the PIN never reaches z2m's database.",
        ),
    e
        .binary("modern_code_clear", ea.SET, true, false)
        .withDescription(
            "Opt in to clearPinCode 0x07 / clearRfidCode 0x18; the default is the legacy DATEK delete 0x01, the only clear this firmware accepts",
        ),
];

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["YRD446 BLE TSDB"],
        model: "YRD426NRSC",
        vendor: "Yale",
        description: "Assure lock",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRL256 TS"],
        model: "YRL256 TS",
        vendor: "Yale",
        description: "Assure lock",
        extend: [m.battery(), m.lock({pinCodeCount: 250})],
    },
    {
        zigbeeModel: ["YRD226 TSDB", "YRD226L TSDB"],
        model: "YRD226HA2619",
        vendor: "Yale",
        description: "Assure lock",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRD256 TSDB", "YRD256L TSDB"],
        model: "YRD256HA20BP",
        vendor: "Yale",
        description: "Assure lock SL",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRD256-TSDB"],
        model: "YAYRD256HA2619",
        vendor: "Yale",
        description: "Assure lock SL",
        fromZigbee: [fzLocal.c4_lock_operation_event],
        extend: [lockExtend({}, false)],
    },
    {
        zigbeeModel: ["YRD652 TSDB", "YRD652L TSDB"],
        model: "YRD652HA20BP",
        vendor: "Yale",
        description: "Assure lock SL",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["0600000001"],
        model: "YMF30",
        vendor: "Yale",
        description: "Digital lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["iZBModule01", "0700000001"],
        model: "YMF40/YDM4109+/YDF40",
        vendor: "Yale",
        description: "Real living lock / Intelligent biometric digital lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRD210 PB DB"],
        model: "YRD210-HA-605",
        vendor: "Yale",
        description: "Real living keyless push button deadbolt lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRL220 TS LL"],
        // The zigbee module card indicate that the module will work on YRD 221 and YRD 221RL also
        model: "YRL-220L",
        vendor: "Yale",
        description: "Real living keyless leveler lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRD226/246 TSDB"],
        model: "YRD226/246 TSDB",
        vendor: "Yale",
        description: "Assure lock",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRD220/240 TSDB"],
        model: "YRD220/YRD221",
        vendor: "Yale",
        description: "Lockwood keyless push button deadbolt lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRD246 TSDB"],
        model: "YRD246HA20BP",
        vendor: "Yale",
        description: "Assure lock key free deadbolt with Zigbee",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRM476 TS BLE"],
        model: "YRM476",
        vendor: "Yale",
        description: "Assure lock",
        extend: [m.battery(), m.lock({pinCodeCount: 250})],
    },
    {
        zigbeeModel: ["YRD216 PBDB"],
        model: "YRD216-HA2-619",
        vendor: "Yale",
        description: "Real living keyless push button deadbolt lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRL226L TS"],
        model: "YRL226L TS",
        vendor: "Yale",
        description: "Assure lock SL",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRL226 TS"],
        model: "YRL226 TS",
        vendor: "Yale",
        description: "Assure lock SL",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRD410 TS", "YRD410 PB", "YRD410-PB"],
        model: "YRD410-BLE",
        vendor: "Yale",
        description: "Assure lock 2",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRD420 TS"],
        model: "YRD420-BLE",
        vendor: "Yale",
        description: "Assure lock 2",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YMC420", "YMC 420", "YMC420 W", "YMC 420 W"],
        model: "YMC420-W",
        vendor: "Yale",
        description: "Digital Lock YMC 420 W",
        fromZigbee: [fzLocal.ymc_action],
        extend: [lockExtend()],
        exposes: [
            e.action([
                "password_unlock",
                "unlock",
                "auto_lock",
                "rfid_unlock",
                "fingerprint_unlock",
                "unlock_failure_invalid_pin_or_id",
                "unlock_failure_invalid_schedule",
                "one_touch_lock",
                "key_lock",
                "key_unlock",
                "schedule_lock",
                "schedule_unlock",
                "manual_lock",
                "manual_unlock",
                "non_access_user_operational_event",
            ]),
        ],
    },
    {
        zigbeeModel: ["YDM60"],
        model: "YDM60",
        vendor: "Yale",
        description: "Digital lock",
        fromZigbee: [fzLocal.ymc_action],
        extend: [lockExtend()],
        exposes: [
            e.action([
                "password_unlock",
                "unlock",
                "auto_lock",
                "rfid_unlock",
                "fingerprint_unlock",
                "unlock_failure_invalid_pin_or_id",
                "unlock_failure_invalid_schedule",
                "one_touch_lock",
                "key_lock",
                "key_unlock",
                "schedule_lock",
                "schedule_unlock",
                "manual_lock",
                "manual_unlock",
                "non_access_user_operational_event",
            ]),
        ],
    },
    {
        zigbeeModel: ["SOLIS01"],
        model: "SOLIS01",
        vendor: "Yale",
        description: "Solis digital lock",
        fromZigbee: [fzLocal.solis_action],
        // Solis reports batteryPercentageRemaining on a 0-100 scale (not the ZCL
        // 0-200): a live frame reporting 58 corresponds to ~58%, and right after a
        // reboot the firmware sends placeholder values (200/0) until it re-measures.
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["YRD430 TS", "YRD430 PB"],
        model: "YRD430-BLE",
        vendor: "Yale",
        description: "Assure lock 2",
        fromZigbee: [fz.lock_set_pin_code_response],
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["YRD450 TS", "YRD450-F TS"],
        model: "YRD450-BLE",
        vendor: "Yale",
        description: "Assure lock 2",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["LIA"],
        model: "LIA",
        vendor: "Yale",
        description: "Digital Lock Lia",
        fromZigbee: [fzLocal.lia_action],
        extend: [lockExtend()],
    },
    {
        // Appears to be a slightly rebranded Assure lock SL
        // Just with Lockwood | Assa Abloy branding instead of Yale
        // Appears to have been part of a deal with Telstra, hence the T-Lock name
        zigbeeModel: ["YDD-D4F0 TSDB"],
        model: "YDD-D4F0-TSDB",
        vendor: "Yale",
        description: "Lockwood T-Lock",
        extend: [lockExtend()],
    },
    {
        zigbeeModel: ["c700000202", "06ffff2029"],
        model: "YDF40",
        vendor: "Yale",
        description: "Real living lock / Intelligent biometric digital lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}}, {max: 900}, ["closuresDoorLock"])],
    },
    {
        zigbeeModel: ["06ffff2027", "06e01d220c"],
        model: "YMF40A RL",
        vendor: "Yale",
        description: "Real living lock / Intelligent biometric digital lock",
        extend: [lockExtend({battery: {dontDividePercentage: true}})],
    },
    {
        zigbeeModel: ["06e0152204"],
        model: "YMI70A",
        vendor: "Yale",
        description: "Biometric digital lock",
        extend: [m.battery(), m.lock({pinCodeCount: 100})],
    },
    {
        fingerprint: [
            {
                type: "EndDevice",
                manufacturerName: "Yale",
                manufacturerID: 43690,
                powerSource: "Battery",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 10, inputClusters: [0, 9, 10, 257, 64512, 1], outputClusters: []},
                    {ID: 196, profileID: 260, deviceID: 10, inputClusters: [1], outputClusters: []},
                ],
            },
        ],
        model: "ZYA-C4-MOD-S",
        vendor: "Yale",
        description: "Control4 module for Yale KeyFree/Keyless/Doorman/Assure/nexTouch locks",
        extend: [yaleExtend.addManuSpecificAssaDoorLockCluster()],
        fromZigbee: [fz.lock, fzLocal.c4_alarm, fzLocal.c4_assa_lock_attribute],
        toZigbee: [tz.lock, tzLocal.auto_lock_time, tzLocal.volume],
        exposes: [
            e.lock(),
            e.lock_action(),
            e.battery(),
            e.battery_low(),
            e.enum("auto_lock_time", ea.ALL, ["off", "30seconds", "60seconds", "2minutes", "3minutes"]),
            e.enum("volume", ea.ALL, ["silent", "low", "high"]),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("closuresDoorLock", ["lockState"]);
            await endpoint.read<"manuSpecificAssaDoorLock", ManuSpecificAssaDoorLock>("manuSpecificAssaDoorLock", [
                "autoLockTime",
                "wrongCodeAttempts",
                "shutdownTime",
                "batteryLevel",
                "volume",
            ]);
            await reporting.bind(endpoint, coordinatorEndpoint, ["manuSpecificAssaDoorLock"]);
        },
    },
    {
        // The module answers no Basic read until its gate is open, so the ZCL identity of a fresh unit stays empty
        // and the interview fails. Node and simple descriptors are read before that step and identify it alone:
        // the ASSA ABLOY code, an end device, one endpoint with the door lock device id.
        fingerprint: [
            {manufacturerID: Zcl.ManufacturerCode.ASSA_ABLOY, type: "EndDevice", endpoints: [{ID: 1, profileID: 0x0104, deviceID: 0x000a}]},
            {manufacturerName: "ASSA ABLOY", modelID: "Yale YMZB-100"},
            {modelID: "YMZB-100"},
        ],
        model: "YMZB-100",
        vendor: "Yale",
        description: "Doorman V2N lock module",
        options: doormanOptions,
        extend: [m.deviceAddCustomCluster(doorman.clusterName, doorman.clusterDefinition), m.skipDefaultResponse()],
        fromZigbee: [
            fz.lock,
            doormanFz.alarmReport,
            doormanFz.paramRsp,
            doormanFz.productData,
            doormanFz.userSlot,
            doormanFz.sessionEstablished,
            doormanFz.integrationModeAct,
            doormanFz.challenge,
        ],
        toZigbee: [
            doormanTz.state,
            doormanTz.pinCode,
            doormanTz.rfidCode,
            doormanTz.commission,
            doormanTz.clearAll,
            doormanParam("silent_mode"),
            doormanParam("auto_relock"),
            doormanParam("language"),
            doormanParam("arm_hold_time"),
            doormanParam("alarm_mode"),
            doormanParam("part_alarm_enabled"),
            doormanParam("user_code_blocking"),
        ],
        exposes: doormanExposes,
    },
];
