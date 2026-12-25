import {createHash} from "node:crypto";
import type {Types as ZHTypes} from "zigbee-herdsman";
import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Fz, KeyValue, ModernExtend, Reporting, Tz, Zh} from "../lib/types";
import {assertObject, getFromLookup, getFromLookupByValue} from "../lib/utils";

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

interface YaleDoormanCluster {
    attributes: never;
    commands: {
        deleteUser: {user: number};
        integrationRequest: {payload: Buffer};
        getParameter: {id: number};
        setParameter: {id: number; value: number};
        challengeResponse: {digest: Buffer};
    };
    commandResponses: {
        parameter: {status: number; error: number; id: number; value: number};
        alarm: {status: number; error: number; type: number; level: number};
        unknownTag: {status: number; error: number; body: Buffer};
        sessionEstablished: Record<string, never>;
        challenge: {challenge: Buffer};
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
                    9: {state: "UNLOCK", lock_state: "not_fully_locked", alarm: "deadbolt_jammed"},
                    18: {action: "keypad_lock", state: "LOCK", lock_state: "locked"},
                    19: {action: "keypad_unlock", state: "UNLOCK", lock_state: "unlocked"},
                    21: {action: "manual_lock_key_or_thumbturn", state: "LOCK", lock_state: "locked"},
                    22: {action: "manual_unlock_key_or_thumbturn", state: "UNLOCK", lock_state: "unlocked"},
                    24: {action: "lock_module", state: "LOCK", lock_state: "locked"},
                    25: {action: "unlock_module", state: "UNLOCK", lock_state: "unlocked"},
                    27: {action: "auto_lock", state: "LOCK", lock_state: "locked"},
                    32: {action: "manual_lock_touch", state: "LOCK", lock_state: "locked"},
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

const doormanEnableKeys = {
    eva: "D7A532FA1DA83B937B9FDD1C899EA763DE2407704DE9DD447024FA9EA73FE484",
    futurehome: "101112131404050607081a1b1c1d15161718191e1f00010203090a0b0c0d0e0f",
};

const doormanParameters: Record<string, {id: number; values: Record<string, number>}> = {
    volume: {id: 0x01, values: {silent: 1, low: 2, high: 3}},
    auto_relock: {id: 0x02, values: {OFF: 0x00, ON: 0xff}},
    language: {id: 0x05, values: {english: 1, danish: 4, norwegian: 5, swedish: 6}},
    alarm_mode: {id: 0x11, values: {off: 0, home: 1, away: 2}},
    part_alarm: {id: 0x12, values: {OFF: 0, ON: 1}},
};

const doormanAlarms: Record<number, {action: string} & KeyValue> = {
    9: {action: "jammed"},
    18: {action: "keypad_lock", state: "LOCK", lock_state: "locked"},
    19: {action: "keypad_unlock", state: "UNLOCK", lock_state: "unlocked"},
    21: {action: "manual_lock", state: "LOCK", lock_state: "locked"},
    22: {action: "manual_unlock", state: "UNLOCK", lock_state: "unlocked"},
    24: {action: "rf_lock", state: "LOCK", lock_state: "locked"},
    25: {action: "rf_unlock", state: "UNLOCK", lock_state: "unlocked"},
    27: {action: "auto_lock", state: "LOCK", lock_state: "locked"},
    32: {action: "tag_lock", state: "LOCK", lock_state: "locked"},
    33: {action: "tag_unlock", state: "UNLOCK", lock_state: "unlocked"},
    40: {action: "failed_to_lock"},
};

const doormanTamperAlarms: Record<number, {action: string} & KeyValue> = {
    1: {action: "tamper_invalid_code"},
    2: {action: "tamper_cover_removed"},
    3: {action: "tamper_force_open", door_state: "error_forced_open"},
};

const doormanCommandOptions = {disableDefaultResponse: true, sendPolicy: "immediate" as const};

// Not persisted: after a restart the gate state is unknown
const doormanGateOpen = new Map<string, boolean>();

/** Activates the module in the lock, the code becomes a user PIN in the given slot */
const doormanRequestIntegration = async (endpoint: Zh.Endpoint, options: KeyValue) => {
    if (options.integration_slot == null || options.integration_code == null) return;
    const code = String(options.integration_code);
    if (!/^\d{5,6}$/.test(code)) throw new Error("integration_code must be 5 or 6 digits");
    const payload = Buffer.from([Number(options.integration_slot), 0x00, ...Buffer.from(code.padEnd(6, "f"), "hex"), ...Buffer.alloc(12, 0xff)]);
    await endpoint.command<"yaleDoorman", "integrationRequest", YaleDoormanCluster>(
        "yaleDoorman",
        "integrationRequest",
        {payload},
        doormanCommandOptions,
    );
};

const fzDoorman = {
    challenge: {
        cluster: "yaleDoorman",
        type: ["commandChallenge"],
        convert: async (model, msg, publish, options, meta) => {
            doormanGateOpen.set(msg.device.ieeeAddr, false);
            // The module ignores all messages after boot until its challenge is answered
            const networkAddress = Buffer.alloc(2);
            networkAddress.writeUInt16BE(msg.device.networkAddress);
            const enableKeys = options.enable_key == null ? Object.values(doormanEnableKeys) : [getFromLookup(options.enable_key, doormanEnableKeys)];
            // Mismatched digests are consumed by the module's gate hook with no side effect; the challenge stays open
            for (const enableKey of enableKeys) {
                const digest = createHash("sha256").update(msg.data.challenge).update(networkAddress).update(Buffer.from(enableKey, "hex")).digest();
                await msg.endpoint.command<"yaleDoorman", "challengeResponse", YaleDoormanCluster>(
                    "yaleDoorman",
                    "challengeResponse",
                    {digest},
                    doormanCommandOptions,
                );
            }
            await doormanRequestIntegration(msg.endpoint, options);
        },
    } satisfies Fz.Converter<"yaleDoorman", YaleDoormanCluster, ["commandChallenge"]>,
    session_established: {
        cluster: "yaleDoorman",
        type: ["commandSessionEstablished"],
        convert: async (model, msg, publish, options, meta) => {
            doormanGateOpen.set(msg.device.ieeeAddr, true);
            // Integration has to be requested again each time the module (re)connects to the lock
            await doormanRequestIntegration(msg.endpoint, options);
        },
    } satisfies Fz.Converter<"yaleDoorman", YaleDoormanCluster, ["commandSessionEstablished"]>,
    alarm: {
        cluster: "yaleDoorman",
        type: ["commandAlarm"],
        convert: (model, msg, publish, options, meta) => {
            doormanGateOpen.set(msg.device.ieeeAddr, true);
            const {status, type, level} = msg.data;
            const result: KeyValue = {battery_low: (status & 0x80) !== 0 || type === 0xa7};
            if (type === 0x23 && level <= 1) result.door_state = level === 0 ? "open" : "closed";
            return {...result, ...(type === 0xa1 ? doormanTamperAlarms[level] : doormanAlarms[type])};
        },
    } satisfies Fz.Converter<"yaleDoorman", YaleDoormanCluster, ["commandAlarm"]>,
    parameter: {
        cluster: "yaleDoorman",
        type: ["commandParameter"],
        convert: (model, msg, publish, options, meta) => {
            doormanGateOpen.set(msg.device.ieeeAddr, true);
            const parameter = Object.entries(doormanParameters).find(([, {id}]) => id === msg.data.id);
            if (parameter) return {[parameter[0]]: getFromLookupByValue(msg.data.value, parameter[1].values)};
        },
    } satisfies Fz.Converter<"yaleDoorman", YaleDoormanCluster, ["commandParameter"]>,
    unknownTag: {
        cluster: "yaleDoorman",
        type: ["commandUnknownTag"],
        convert: (model, msg, publish, options, meta) => {
            doormanGateOpen.set(msg.device.ieeeAddr, true);
            // body: 0xff, four UID bytes, three 0xff
            if (msg.data.body.length >= 5) return {unknown_tag: msg.data.body.subarray(1, 5).toString("hex")};
        },
    } satisfies Fz.Converter<"yaleDoorman", YaleDoormanCluster, ["commandUnknownTag"]>,
};

const tzDoorman = {
    state: {
        key: ["state"],
        convertSet: tz.lock.convertSet,
        convertGet: async (entity, key, meta) => {
            if (meta.device && doormanGateOpen.get(meta.device.ieeeAddr) === true) await entity.read("closuresDoorLock", ["lockState"]);
        },
    } satisfies Tz.Converter,
    parameter: {
        key: Object.keys(doormanParameters),
        convertSet: async (entity, key, value, meta) => {
            const {id, values} = doormanParameters[key];
            await entity.command<"yaleDoorman", "setParameter", YaleDoormanCluster>(
                "yaleDoorman",
                "setParameter",
                {id, value: getFromLookup(value, values)},
                doormanCommandOptions,
            );
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.command<"yaleDoorman", "getParameter", YaleDoormanCluster>(
                "yaleDoorman",
                "getParameter",
                {id: doormanParameters[key].id},
                doormanCommandOptions,
            );
        },
    } satisfies Tz.Converter,
    pin_code: {
        key: ["pin_code"],
        convertSet: async (entity, key, value, meta) => {
            assertObject(value, key);
            const {user, pin_code: pinCode} = value;
            if (!Number.isInteger(user) || user < 0 || user > 9) throw new Error("user must be in range 0-9");
            if (!pinCode) {
                await entity.command<"yaleDoorman", "deleteUser", YaleDoormanCluster>("yaleDoorman", "deleteUser", {user}, doormanCommandOptions);
            } else {
                if (!/^(\d{4}|\d{6})$/.test(pinCode)) throw new Error("pin_code must be 4 or 6 digits");
                await entity.command(
                    "closuresDoorLock",
                    "setPinCode",
                    // Lock expects the digits packed as BCD
                    {userid: user, userstatus: 1, usertype: 0, pincodevalue: Buffer.from(String(pinCode), "hex")},
                    {...doormanCommandOptions, disableResponse: true},
                );
            }
        },
    } satisfies Tz.Converter,
    rfid_code: {
        key: ["rfid_code"],
        convertSet: async (entity, key, value, meta) => {
            assertObject(value, key);
            const {user, rfid_code: rfidCode} = value;
            if (!Number.isInteger(user) || user < 10 || user > 19) throw new Error("user must be in range 10-19");
            if (!rfidCode) {
                await entity.command<"yaleDoorman", "deleteUser", YaleDoormanCluster>("yaleDoorman", "deleteUser", {user}, doormanCommandOptions);
            } else {
                if (!/^([0-9a-fA-F]{2})+$/.test(rfidCode) || rfidCode.length > 64) {
                    throw new Error("rfid_code must be the tag UID as up to 32 hex bytes");
                }
                await entity.command(
                    "closuresDoorLock",
                    "setRfidCode",
                    {userid: user, userstatus: 1, usertype: 0, pincodevalue: Buffer.from(rfidCode, "hex")},
                    {...doormanCommandOptions, disableResponse: true},
                );
            }
        },
    } satisfies Tz.Converter,
};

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
            // Some modules report a model ID; definitions are looked up by model ID first,
            // so without this they never reach the fingerprint above.
            {modelID: "Cap", manufacturerName: "Yale"},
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
        zigbeeModel: ["Yale YMZB-100", "YMZB-100"],
        // Doesn't respond to genBasic reads until its challenge is answered, so modelID is missing after the first interview
        fingerprint: [
            {manufacturerID: Zcl.ManufacturerCode.ASSA_ABLOY, type: "EndDevice", endpoints: [{ID: 1, profileID: 0x0104, deviceID: 0x000a}]},
        ],
        model: "YMZB-100",
        vendor: "Yale",
        description: "Doorman V2N lock module",
        extend: [
            m.deviceAddCustomCluster("yaleDoorman", {
                name: "yaleDoorman",
                ID: 0xeacc,
                attributes: {},
                commands: {
                    deleteUser: {name: "deleteUser", ID: 0x01, parameters: [{name: "user", type: Zcl.DataType.UINT8}]},
                    integrationRequest: {
                        name: "integrationRequest",
                        ID: 0x25,
                        parameters: [{name: "payload", type: Zcl.BuffaloZclDataType.BUFFER}],
                    },
                    getParameter: {name: "getParameter", ID: 0xfc, parameters: [{name: "id", type: Zcl.DataType.UINT8}]},
                    setParameter: {
                        name: "setParameter",
                        ID: 0xfd,
                        parameters: [
                            {name: "id", type: Zcl.DataType.UINT8},
                            {name: "value", type: Zcl.DataType.UINT8},
                        ],
                    },
                    challengeResponse: {
                        name: "challengeResponse",
                        ID: 0xfe,
                        parameters: [{name: "digest", type: Zcl.BuffaloZclDataType.BUFFER}],
                    },
                },
                commandsResponse: {
                    parameter: {
                        name: "parameter",
                        ID: 0x19,
                        parameters: [
                            {name: "status", type: Zcl.DataType.UINT8},
                            {name: "error", type: Zcl.DataType.UINT8},
                            {name: "id", type: Zcl.DataType.UINT8},
                            // Not UINT8 since 0xff (auto relock on) would be parsed as invalid
                            {name: "value", type: Zcl.DataType.DATA8},
                        ],
                    },
                    alarm: {
                        name: "alarm",
                        ID: 0x30,
                        parameters: [
                            {name: "status", type: Zcl.DataType.UINT8},
                            {name: "error", type: Zcl.DataType.UINT8},
                            {name: "type", type: Zcl.DataType.UINT8},
                            {name: "level", type: Zcl.DataType.UINT8},
                        ],
                    },
                    unknownTag: {
                        name: "unknownTag",
                        ID: 0x38,
                        parameters: [
                            {name: "status", type: Zcl.DataType.UINT8},
                            {name: "error", type: Zcl.DataType.UINT8},
                            {name: "body", type: Zcl.BuffaloZclDataType.BUFFER},
                        ],
                    },
                    sessionEstablished: {name: "sessionEstablished", ID: 0x3b, parameters: []},
                    challenge: {name: "challenge", ID: 0xfe, parameters: [{name: "challenge", type: Zcl.BuffaloZclDataType.BUFFER}]},
                },
            }),
            // Lock only accepts lock/unlock without a pincode field and doesn't respond to it
            m.deviceAddCustomCluster("closuresDoorLock", {
                name: "closuresDoorLock",
                ID: Zcl.Clusters.closuresDoorLock.ID,
                attributes: {},
                commands: {
                    lockDoor: {name: "lockDoor", ID: 0x00, parameters: []},
                    unlockDoor: {name: "unlockDoor", ID: 0x01, parameters: []},
                },
                commandsResponse: {},
            }),
            m.skipDefaultResponse(),
        ],
        fromZigbee: [fz.lock, fzDoorman.challenge, fzDoorman.session_established, fzDoorman.alarm, fzDoorman.parameter, fzDoorman.unknownTag],
        toZigbee: [tzDoorman.state, tzDoorman.parameter, tzDoorman.pin_code, tzDoorman.rfid_code],
        meta: {disableDefaultResponse: true},
        onEvent: async (event) => {
            if (event.type === "deviceOptionsChanged") await doormanRequestIntegration(event.data.device.getEndpoint(1), event.data.to);
        },
        options: [
            e
                .enum("enable_key", ea.SET, Object.keys(doormanEnableKeys))
                .withDescription(
                    "Firmware variant of the module; unset answers every known key. A wrong key only leaves the gate closed; challenges keep arriving about every 60 s",
                ),
            e
                .numeric("integration_slot", ea.SET)
                .withValueMin(0)
                .withValueMax(19)
                .withDescription("User slot in which the integration code is stored, required to control the lock"),
            e
                .text("integration_code", ea.SET)
                .withDescription(
                    "5 or 6 digit code used to activate the module, required to control the lock. Becomes a valid PIN code for the lock",
                ),
        ],
        exposes: [
            e.lock(),
            e.door_state(),
            e.battery_low(),
            e.action([...Object.values(doormanAlarms), ...Object.values(doormanTamperAlarms)].map((a) => a.action)),
            e.enum("volume", ea.ALL, Object.keys(doormanParameters.volume.values)).withCategory("config"),
            e.binary("auto_relock", ea.ALL, "ON", "OFF").withCategory("config"),
            e.enum("language", ea.ALL, Object.keys(doormanParameters.language.values)).withCategory("config"),
            e.enum("alarm_mode", ea.ALL, Object.keys(doormanParameters.alarm_mode.values)).withCategory("config"),
            e
                .binary("part_alarm", ea.ALL, "ON", "OFF")
                .withDescription("When enabled, unlocking is delayed by ~9 seconds to allow disarming an alarm")
                .withCategory("config"),
            e
                .composite("pin_code", "pin_code", ea.SET)
                .withFeature(e.numeric("user", ea.SET).withValueMin(0).withValueMax(9))
                .withFeature(e.text("pin_code", ea.SET).withDescription("4 or 6 digits, leave empty to clear")),
            e
                .composite("rfid_code", "rfid_code", ea.SET)
                .withFeature(e.numeric("user", ea.SET).withValueMin(10).withValueMax(19))
                .withFeature(e.text("rfid_code", ea.SET).withDescription("Hex tag UID, leave empty to clear")),
            e
                .text("unknown_tag", ea.STATE)
                .withCategory("diagnostic")
                .withDescription("UID of the last tag the lock rejected, to copy into rfid_code"),
        ],
    },
];
