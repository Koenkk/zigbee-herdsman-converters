import * as exposes from "../lib/exposes";
import * as reporting from "../lib/reporting";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;
const te = tuya.exposes;

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0002", ["_TZ3210_5ksufhqi"]),
        model: "NFZB-2",
        vendor: "Nova Digital",
        description: "2-Gang switch with backlight, countdown and inching",
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.modernExtend.tuyaOnOff({
                powerOutageMemory: true,
                backlightModeOffOn: true,
                indicatorMode: true,
                onOffCountdown: true,
                inchingSwitch: true,
                endpoints: ["l1", "l2"],
            }),
            tuya.clusters.addTuyaCommonPrivateCluster(),
        ],
        endpoint: () => {
            return {l1: 1, l2: 2};
        },
        meta: {multiEndpoint: true},
        configure: async (device, coordinatorEndpoint) => {
            await tuya.configureMagicPacket(device, coordinatorEndpoint);
            await reporting.bind(device.getEndpoint(1), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(2), coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(device.getEndpoint(1));
            await reporting.onOff(device.getEndpoint(2));
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_dqy15zxy"]),
        model: "ZCMR-1",
        vendor: "Nova Digital",
        description: "Roller blind motor",
        extend: [
            tuya.modernExtend.tuyaBase({
                dp: true,
                queryOnConfigure: true,
            }),
        ],
        exposes: [
            e.cover_position().setAccess("position", ea.STATE_SET),
            e
                .enum("reverse_direction", ea.STATE_SET, ["forward", "back"])
                .withDescription("Reverse the motor direction. This resets the upper and lower limits; recalibrate them using border afterwards."),
            e.enum("border", ea.SET, ["up", "down"]).withDescription("Store the current position as the upper or lower limit"),
            e
                .enum("situation_set", ea.STATE, ["fully_open", "fully_close"])
                .withDescription("Indicates whether 100% represents fully open or fully closed"),
            e.numeric("travel_time", ea.STATE).withUnit("ms").withDescription("Total calibrated travel time"),
            e
                .numeric("position_best", ea.STATE)
                .withValueMin(0)
                .withValueMax(100)
                .withUnit("%")
                .withDescription("Preset position stored by the motor"),
        ],
        meta: {
            tuyaDatapoints: [
                [
                    1,
                    "state",
                    tuya.valueConverterBasic.lookup({
                        OPEN: tuya.enum(0),
                        STOP: tuya.enum(1),
                        CLOSE: tuya.enum(2),
                    }),
                ],
                [2, "position", tuya.valueConverter.coverPosition],
                [3, "position", tuya.valueConverter.coverPosition],
                [
                    5,
                    "reverse_direction",
                    tuya.valueConverterBasic.lookup({
                        forward: tuya.enum(0),
                        back: tuya.enum(1),
                    }),
                ],
                [10, "travel_time", tuya.valueConverter.raw],
                [
                    11,
                    "situation_set",
                    tuya.valueConverterBasic.lookup({
                        fully_open: tuya.enum(0),
                        fully_close: tuya.enum(1),
                    }),
                ],
                [
                    16,
                    "border",
                    tuya.valueConverterBasic.lookup({
                        up: tuya.enum(0),
                        down: tuya.enum(1),
                        up_delete: tuya.enum(2),
                        down_delete: tuya.enum(3),
                        remove_top_bottom: tuya.enum(4),
                    }),
                ],
                [19, "position_best", tuya.valueConverter.raw],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_xcafstwt"]),
        model: "ZBCMR-30",
        vendor: "Nova Digital",
        description: "Tubular blind motor",
        extend: [tuya.modernExtend.tuyaBase({dp: true, queryOnConfigure: true})],
        options: [exposes.options.invert_cover()],
        exposes: [te.coverPosition(), te.motorDirection(), te.coverLimit()],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.coverAction],
                // DP3 (direction of last movement) is not exposed as motor_state since it never reports stopped
                // DP9 = set, DP8 = report
                [9, "position", tuya.valueConverter.coverPosition],
                [8, "position", tuya.valueConverter.coverPosition],
                [11, "motor_direction", tuya.valueConverter.tubularMotorDirection],
                [16, "cover_limit", tuya.valueConverter.coverLimit],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_tdhnhhiy"]),
        model: "SYZB-6W",
        vendor: "Nova Digital",
        description: "6 gang switch 4x4 with backlight and power_behavior",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            device.powerSource = "Mains (single phase)";
            device.save();
        },
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            tuya.exposes.switch().withEndpoint("l4"),
            tuya.exposes.switch().withEndpoint("l5"),
            tuya.exposes.switch().withEndpoint("l6"),
            tuya.exposes.powerOnBehavior(),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
        ],
        endpoint: (device) => {
            return {l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1};
        },
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],
                [
                    14,
                    "power_on_behavior",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        on: tuya.enum(1),
                        previous: tuya.enum(2),
                    }),
                ],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_nvxorhcj"]),
        model: "ZTS-8W-B",
        vendor: "Nova Digital",
        description: "8 gang switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
            e.switch().withEndpoint("l6"),
            e.switch().withEndpoint("l7"),
            e.switch().withEndpoint("l8"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "previous"]).withDescription("Power On Behavior Status"),
            e.enum("backlight_mode", ea.STATE_SET, ["off", "relay", "position"]).withDescription("Status indicator"),
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1, l7: 1, l8: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],
                [101, "state_l7", tuya.valueConverter.onOff],
                [102, "state_l8", tuya.valueConverter.onOff],
                [
                    14,
                    "power_on_behavior",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        on: tuya.enum(1),
                        previous: tuya.enum(2),
                    }),
                ],
                [
                    15,
                    "backlight_mode",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        relay: tuya.enum(1),
                        position: tuya.enum(2),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_kow4ok3t"]),
        model: "ZTS-8B",
        vendor: "Nova Digital",
        description: "8 gang switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            tuya.exposes.switch().withEndpoint("l4"),
            tuya.exposes.switch().withEndpoint("l5"),
            tuya.exposes.switch().withEndpoint("l6"),
            tuya.exposes.switch().withEndpoint("l7"),
            tuya.exposes.switch().withEndpoint("l8"),
            e.power_on_behavior(["off", "on", "previous"]).withDescription("PowerOnBehavior Status"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
        ],
        endpoint: (device) => {
            return {l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1, l7: 1, l8: 1};
        },
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],
                [101, "state_l7", tuya.valueConverter.onOff],
                [102, "state_l8", tuya.valueConverter.onOff],
                [14, "power_on_behavior", tuya.valueConverter.powerOnBehaviorEnum],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_tayx2ud6"]),
        model: "TS0601_ND_4Gang",
        vendor: "Nova Digital",
        description: "4-Gang Smart Touch Switch (Tuya TS0601)",
        extend: [tuya.modernExtend.tuyaBase({dp: true, timeStart: "2000"})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "previous"]).withDescription("Power-on behavior"),
            e.enum("backlight_mode", ea.STATE_SET, ["off", "relay", "position"]).withDescription("Backlight mode"),
            e.binary("backlight", ea.STATE_SET, "ON", "OFF").withDescription("Backlight on/off"),
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [14, "power_on_behavior", tuya.valueConverter.powerOnBehaviorEnum],
                [
                    15,
                    "backlight_mode",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        relay: tuya.enum(1),
                        position: tuya.enum(2),
                    }),
                ],
                [16, "backlight", tuya.valueConverter.onOff],
            ],
        },
    },

    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_bb5xlia1"]),
        model: "SA-WK 4X4",
        vendor: "Nova Digital",
        description: "6-channel Zigbee smart switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
            e.switch().withEndpoint("l6"),
            e.switch().withEndpoint("master"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Relay state after power restoration"),
            e.numeric("countdown_l1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withValueStep(1).withUnit("s"),
            e.numeric("countdown_l2", ea.STATE_SET).withValueMin(0).withValueMax(43200).withValueStep(1).withUnit("s"),
            e.numeric("countdown_l3", ea.STATE_SET).withValueMin(0).withValueMax(43200).withValueStep(1).withUnit("s"),
            e.numeric("countdown_l4", ea.STATE_SET).withValueMin(0).withValueMax(43200).withValueStep(1).withUnit("s"),
            e.numeric("countdown_l5", ea.STATE_SET).withValueMin(0).withValueMax(43200).withValueStep(1).withUnit("s"),
            e.numeric("countdown_l6", ea.STATE_SET).withValueMin(0).withValueMax(43200).withValueStep(1).withUnit("s"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("LED indicator operating mode"),
        ],
        endpoint: () => ({
            l1: 1,
            l2: 1,
            l3: 1,
            l4: 1,
            l5: 1,
            l6: 1,
            master: 1,
        }),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],
                [101, "state_master", tuya.valueConverter.onOff],
                [
                    14,
                    "relay_status",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        on: tuya.enum(1),
                        memory: tuya.enum(2),
                    }),
                ],
                [7, "countdown_l1", tuya.valueConverter.raw],
                [8, "countdown_l2", tuya.valueConverter.raw],
                [9, "countdown_l3", tuya.valueConverter.raw],
                [10, "countdown_l4", tuya.valueConverter.raw],
                [11, "countdown_l5", tuya.valueConverter.raw],
                [12, "countdown_l6", tuya.valueConverter.raw],
                [
                    15,
                    "light_mode",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        relay: tuya.enum(1),
                        pos: tuya.enum(2),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE20C1000000_9segdjw4"]),
        model: "MS-TRI-ZB",
        vendor: "Nova Digital",
        description: "Smart single-phase 3-channel bidirectional energy meter",
        extend: [
            tuya.modernExtend.tuyaBase({
                dp: true,
                queryOnConfigure: true,
            }),
        ],
        exposes: [
            e.switch().setAccess("state", ea.STATE_SET),
            e.voltage(),
            e.power(),
            e.energy(),
            e.produced_energy(),
            e.temperature(),
            e.current().withEndpoint("l1"),
            e.power().withEndpoint("l1"),
            e.power_factor().withEndpoint("l1"),
            e.energy().withEndpoint("l1"),
            e.produced_energy().withEndpoint("l1"),
            e.current().withEndpoint("l2"),
            e.power().withEndpoint("l2"),
            e.power_factor().withEndpoint("l2"),
            e.energy().withEndpoint("l2"),
            e.produced_energy().withEndpoint("l2"),
            e.current().withEndpoint("l3"),
            e.power().withEndpoint("l3"),
            e.power_factor().withEndpoint("l3"),
            e.energy().withEndpoint("l3"),
            e.produced_energy().withEndpoint("l3"),
            e.numeric("power_setting", ea.STATE_SET).withUnit("W").withValueMin(0).withValueMax(3680).withEndpoint("l1"),
            e.numeric("power_setting", ea.STATE_SET).withUnit("W").withValueMin(0).withValueMax(3680).withEndpoint("l2"),
            e.numeric("power_setting", ea.STATE_SET).withUnit("W").withValueMin(0).withValueMax(3680).withEndpoint("l3"),
            e.binary("power_alarm", ea.STATE, true, false).withEndpoint("l1"),
            e.binary("power_alarm", ea.STATE, true, false).withEndpoint("l2"),
            e.binary("power_alarm", ea.STATE, true, false).withEndpoint("l3"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [16, "state", tuya.valueConverter.onOff],
                [1, "energy", tuya.valueConverter.divideBy100],
                [2, "produced_energy", tuya.valueConverter.divideBy100],
                [9, "power", tuya.valueConverter.divideBy10],
                [56, "energy_l1", tuya.valueConverter.divideBy100],
                [57, "produced_energy_l1", tuya.valueConverter.divideBy100],
                [58, "energy_l2", tuya.valueConverter.divideBy100],
                [59, "produced_energy_l2", tuya.valueConverter.divideBy100],
                [60, "energy_l3", tuya.valueConverter.divideBy100],
                [61, "produced_energy_l3", tuya.valueConverter.divideBy100],
                [101, "voltage", tuya.valueConverter.divideBy10],
                [102, "current_l1", tuya.valueConverter.divideBy1000],
                [103, "current_l2", tuya.valueConverter.divideBy1000],
                [104, "current_l3", tuya.valueConverter.divideBy1000],
                [105, "power_l1", tuya.valueConverter.divideBy10],
                [106, "power_l2", tuya.valueConverter.divideBy10],
                [107, "power_l3", tuya.valueConverter.divideBy10],
                [108, "power_factor_l1", tuya.valueConverter.raw],
                [109, "power_factor_l2", tuya.valueConverter.raw],
                [110, "power_factor_l3", tuya.valueConverter.raw],
                [111, "power_setting_l1", tuya.valueConverter.raw],
                [112, "power_setting_l2", tuya.valueConverter.raw],
                [113, "power_setting_l3", tuya.valueConverter.raw],
                [114, "power_alarm_l1", tuya.valueConverter.raw],
                [115, "power_alarm_l2", tuya.valueConverter.raw],
                [116, "power_alarm_l3", tuya.valueConverter.raw],
                [131, "temperature", tuya.valueConverter.divideBy10],
            ],
        },
        endpoint: () => ({l1: 1, l2: 1, l3: 1}),
    },
];
