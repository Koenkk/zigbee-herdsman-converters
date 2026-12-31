import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import {
    eLegrand,
    fzLegrand,
    type LegrandDevicesCluster,
    type LegrandHaElectricalMeasurement,
    legrandExtend,
    legrandOptions,
    readInitialBatteryState,
    tzLegrand,
} from "../lib/legrand";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Fz} from "../lib/types";
import {ignoreErrors, ignoreUnsupportedAttribute} from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

const fzLocal = {
    command_recall_by_groupid: {
        cluster: "genScenes",
        type: ["commandRecall"],
        convert: (model, msg, publish, options, meta) => {
            const groupMap: {[key: number]: string} = {
                65517: "button_1",
                65516: "button_2",
                65515: "button_3",
                65514: "button_4",
            };
            const groupId: number = msg.data.groupid;
            const action = groupMap[groupId] ?? `recall_group_${groupId}`;
            return {action, action_group: groupId};
        },
    } satisfies Fz.Converter<"genScenes", undefined, ["commandRecall"]>,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: [
            " Pocket remote\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000",
            " Wireless Scenes Command\u0000\u0000\u0000\u0000\u0000\u0000\u0000",
        ],
        model: "067755",
        vendor: "Legrand",
        description: "Wireless 4 scenes control",
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}, publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fz.battery, fzLocal.command_recall_by_groupid],
        toZigbee: [],
        exposes: [e.battery(), e.action(["identify", "button_1", "button_2", "button_3", "button_4"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "genPollCtrl"]);
        },
    },
    {
        zigbeeModel: [
            " Dry contact\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000",
        ],
        model: "412173",
        vendor: "Legrand",
        description: "DIN dry contactor module",
        whiteLabel: [{vendor: "BTicino", model: "FC80AC"}],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.onOff()],
        ota: true,
        fromZigbee: [fz.identify, fz.electrical_measurement, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.legrand_device_mode, tzLegrand.identify, tz.electrical_measurement_power],
        exposes: [
            e.power().withAccess(ea.STATE_GET),
            e
                .enum("device_mode", ea.ALL, ["switch", "auto"])
                .withDescription("switch: allow on/off, auto will use wired action via C1/C2 on contactor for example with HC/HP"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff", "haElectricalMeasurement"]);
            await reporting.onOff(endpoint);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);
            // Read configuration values that are not sent periodically as well as current power (activePower).
            await endpoint.read("haElectricalMeasurement", [0xf000]);
            await endpoint.read<"haElectricalMeasurement", LegrandHaElectricalMeasurement>("haElectricalMeasurement", [
                "activePower",
                "powerAlarmEnabled",
                "powerAlarmWhThreshold",
            ]);
        },
    },
    {
        zigbeeModel: [
            " Contactor\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000" +
                "\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000",
        ],
        model: "412171",
        vendor: "Legrand",
        description: "DIN contactor module",
        whiteLabel: [{vendor: "BTicino", model: "FC80CC"}],
        extend: [
            legrandExtend.addLegrandDevicesCluster(),
            legrandExtend.addLegrandDevices3Cluster(),
            m.onOff(),
            m.electricityMeter({cluster: "electrical", voltage: false, current: false}),
        ],
        ota: true,
        fromZigbee: [fz.identify, fzLegrand.cluster_fc01, fz.electrical_measurement],
        toZigbee: [tzLegrand.legrand_device_mode, tzLegrand.identify, tzLegrand.auto_mode, tz.electrical_measurement_power],
        exposes: [
            e
                .enum("device_mode", ea.ALL, ["switch", "auto"])
                .withDescription("Switch: allow manual on/off, auto uses contact's C1/C2 wired actions for Peak/Off-Peak electricity rates"),
            e
                .enum("auto_mode", ea.STATE_SET, ["off", "auto", "on_override"])
                .withDescription('Off/auto/on (override) (works only if device is set to "auto" mode)'),
        ],
    },
    {
        zigbeeModel: [
            " Teleruptor\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000" +
                "\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000",
        ],
        model: "412170",
        vendor: "Legrand",
        description: "DIN smart relay for light control",
        whiteLabel: [{vendor: "BTicino", model: "FC80RC"}],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.onOff()],
        ota: true,
        fromZigbee: [fz.identify, fz.electrical_measurement],
        toZigbee: [tzLegrand.identify, tz.electrical_measurement_power],
        exposes: [e.power().withAccess(ea.STATE_GET), eLegrand.identify()],
        version: "0.0.1",
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "haElectricalMeasurement"]);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);

            await endpoint.write<"manuSpecificLegrandDevices", LegrandDevicesCluster>("manuSpecificLegrandDevices", {deviceMode: 3}, legrandOptions);
            await endpoint.read("manuSpecificLegrandDevices", [0x0000], legrandOptions);
        },
    },
    {
        zigbeeModel: [" Shutters central remote switch"],
        model: "067646",
        vendor: "Legrand",
        description: "Wireless shutter switch",
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}, publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fz.command_cover_open, fz.command_cover_close, fz.command_cover_stop, fz.battery, fzLegrand.stop_poll_on_checkin],
        toZigbee: [],
        exposes: [e.battery(), e.action(["identify", "open", "close", "stop"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "closuresWindowCovering", "genIdentify"]);
        },
    },
    {
        zigbeeModel: [" Shutter switch with neutral\u0000\u0000\u0000"],
        model: "067776",
        vendor: "Legrand",
        description: "Netatmo wired shutter switch",
        ota: true,
        extend: [
            legrandExtend.addLegrandDevicesCluster(),
            legrandExtend.addLegrandClosuresWindowCovering(),
            tuya.clusters.addTuyaClosuresWindowCoveringCluster(),
        ],
        fromZigbee: [fz.cover_position_tilt, fz.identify, fzLegrand.cluster_fc01, fzLegrand.calibration_mode(false), fzLegrand.command_cover],
        toZigbee: [tz.cover_state, tz.cover_position_tilt, tzLegrand.identify, tzLegrand.led_mode, tzLegrand.calibration_mode(false)],
        exposes: (device, options) => {
            return [
                eLegrand.getCover(device),
                e.action(["identify", "open", "close", "stop", "moving", "stopped"]),
                eLegrand.identify(),
                eLegrand.ledInDark(),
                eLegrand.ledIfOn(),
                eLegrand.getCalibrationModes(false),
            ];
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genBinaryInput", "closuresWindowCovering", "genIdentify"]);
            let p = reporting.payload<"closuresWindowCovering">("currentPositionLiftPercentage", 1, 120, 1);
            await endpoint.configureReporting("closuresWindowCovering", p, legrandOptions);

            p = reporting.payload<"closuresWindowCovering">("currentPositionTiltPercentage", 1, 120, 1);
            await ignoreUnsupportedAttribute(
                async () => await endpoint.configureReporting("closuresWindowCovering", p, legrandOptions),
                "Tilt reporting not supported",
            );
        },
    },
    {
        // Some require coverInverted:
        // - https://github.com/Koenkk/zigbee2mqtt/issues/15101#issuecomment-1356787490
        // - https://github.com/Koenkk/zigbee2mqtt/issues/16090
        fingerprint: [
            {modelID: " Shutter switch with neutral\u0000\u0000\u0000", softwareBuildID: "001a"},
            {
                modelID: " Shutter switch with neutral\u0000\u0000\u0000",
                softwareBuildID:
                    "00d\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u00000\u0012\u0002\u0000" +
                    "\t\u0007\u0000\u0018\u0002\u0003\b\u0000 \u00132\u0000\u0000\u0000\u0000X\u0002\n\u0000\u0000\u0000\u0000d" +
                    "\u0017\u0000\u0018\u0000",
            },
        ],
        model: "067776_inverted",
        vendor: "Legrand",
        description: "Netatmo wired shutter switch",
        ota: true,
        meta: {coverInverted: true},
        fromZigbee: [fz.identify, fzLegrand.binary_input_moving, fz.cover_position_tilt, fzLegrand.cluster_fc01],
        toZigbee: [tz.cover_state, tz.cover_position_tilt, tzLegrand.identify, tzLegrand.led_mode],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [e.cover_position()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genBinaryInput", "closuresWindowCovering", "genIdentify"]);
            await reporting.currentPositionLiftPercentage(endpoint);
        },
    },
    {
        zigbeeModel: [" Shutter SW with level control\u0000"],
        model: "067776A",
        vendor: "Legrand",
        description: "Netatmo wired shutter switch with level control (NLLV)",
        whiteLabel: [
            {
                model: "K4027C/L4027C/N4027C/NT4027C",
                vendor: "BTicino",
                description: "Shutter SW with level control",
                fingerprint: [{hardwareVersion: 9}, {hardwareVersion: 13}, {hardwareVersion: 16}],
            },
        ],
        ota: true,
        extend: [
            legrandExtend.addLegrandDevicesCluster(),
            legrandExtend.addLegrandClosuresWindowCovering(),
            tuya.clusters.addTuyaClosuresWindowCoveringCluster(),
        ],
        fromZigbee: [fz.cover_position_tilt, fzLegrand.cover_moving_state, fz.identify, fzLegrand.cluster_fc01, fzLegrand.calibration_mode(true)],
        toZigbee: [
            tzLegrand.cover_state_with_moving,
            tzLegrand.cover_position_with_moving,
            tzLegrand.cover_moving,
            tzLegrand.identify,
            tzLegrand.led_mode,
            tzLegrand.calibration_mode(true),
        ],
        exposes: (device, options) => {
            return [
                eLegrand.getCover(device),
                e.action(["opening", "closing", "stopped"]),
                e.binary("moving", ea.STATE_GET, true, false).withDescription("Indicates if the cover is currently moving"),
                eLegrand.identify(),
                eLegrand.ledInDark(),
                eLegrand.ledIfOn(),
                eLegrand.getCalibrationModes(true),
            ];
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genBinaryInput", "closuresWindowCovering", "genIdentify"]);
            let p = reporting.payload<"closuresWindowCovering">("currentPositionLiftPercentage", 1, 120, 1);
            await endpoint.configureReporting("closuresWindowCovering", p, legrandOptions);

            p = reporting.payload<"closuresWindowCovering">("currentPositionTiltPercentage", 1, 120, 1);
            await ignoreUnsupportedAttribute(
                async () => await endpoint.configureReporting("closuresWindowCovering", p, legrandOptions),
                "Tilt reporting not supported",
            );
        },
    },
    {
        // LED blinks RED when battery is low
        zigbeeModel: [" Remote switch\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "067773",
        vendor: "Legrand",
        description: "Wireless remote switch",
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}, publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fz.command_on, fz.command_off, fz.command_toggle, fz.command_move, fz.command_stop, fz.battery],
        toZigbee: [],
        exposes: [e.battery(), e.action(["identify", "on", "off", "toggle", "brightness_move_up", "brightness_move_down", "brightness_stop"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "genOnOff", "genLevelCtrl"]);
        },
    },
    {
        // Leading space: the trimmed form catches any NUL-padded variant via normalizeModelID
        zigbeeModel: [" Wired remote on / off switch", "Wired remote on / off switch"],
        model: "WNRL24",
        vendor: "Legrand",
        description: "Wired remote smart switch with Netatmo",
        ota: true,
        meta: {publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fz.command_on, fz.command_off, fz.command_toggle, fz.command_move, fz.command_stop],
        toZigbee: [],
        exposes: [e.action(["identify", "on", "off", "toggle", "brightness_move_up", "brightness_move_down", "brightness_stop"])],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff", "genLevelCtrl"]);
        },
    },
    {
        zigbeeModel: [" Double gangs remote switch\u0000\u0000\u0000\u0000"],
        model: "067774",
        vendor: "Legrand",
        description: "Wireless double remote switch",
        ota: true,
        meta: {multiEndpoint: true, battery: {voltageToPercentage: {min: 2500, max: 3000}}, publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fz.command_on, fz.command_off, fz.command_toggle, fz.command_move, fz.command_stop, fz.battery],
        toZigbee: [],
        exposes: [e.battery(), e.action(["identify", "on", "off", "toggle", "brightness_move_up", "brightness_move_down", "brightness_stop"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "genOnOff", "genLevelCtrl"]);
            const endpoint2 = device.getEndpoint(2);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff", "genLevelCtrl"]);
        },
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
    },
    {
        zigbeeModel: [" Remote toggle switch\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "067694",
        vendor: "Legrand",
        description: "Remote toggle switch",
        whiteLabel: [{vendor: "BTicino", description: "Wireless control module for a traditional two-way switch or pushbutton", model: "3577C"}],
        ota: true,
        fromZigbee: [fz.identify, fz.command_on, fz.command_off, fz.command_toggle, fz.battery],
        toZigbee: [],
        exposes: [e.battery(), e.action(["identify", "on", "off", "toggle"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "genOnOff"]);
        },
    },
    {
        zigbeeModel: [" Dimmer switch w/o neutral\u0000\u0000\u0000\u0000\u0000"],
        model: "067771",
        vendor: "Legrand",
        description: "Wired switch without neutral",
        ota: true,
        fromZigbee: [fz.identify, fz.level_config, fz.lighting_ballast_configuration, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.led_mode, tzLegrand.legrand_device_mode, tzLegrand.identify, tz.ballast_config, tz.level_config],
        exposes: [
            e.numeric("ballast_minimum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the minimum brightness value"),
            e.numeric("ballast_maximum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the maximum brightness value"),
            e.binary("device_mode", ea.ALL, "dimmer_on", "dimmer_off").withDescription("Allow the device to change brightness"),
            eLegrand.ledInDark(),
            eLegrand.ledIfOn(),
        ],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.light({configureReporting: true, levelConfig: {features: ["on_level"]}})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genBinaryInput"]);
            // Non-dimmer units don't support lightingBallastCfg
            await ignoreErrors(
                () => reporting.bind(endpoint, coordinatorEndpoint, ["lightingBallastCfg"]),
                ["INVALID_EP"],
                "lightingBallastCfg bind",
            );
        },
    },
    {
        zigbeeModel: [" Dimmer switch w/o neutral evo\u0000"],
        model: "199182",
        vendor: "Legrand",
        description: "Wired switch without neutral",
        ota: true,
        fromZigbee: [fz.identify, fz.lighting_ballast_configuration, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.led_mode, tzLegrand.legrand_device_mode, tzLegrand.identify, tz.ballast_config],
        exposes: [
            e.numeric("ballast_minimum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the minimum brightness value"),
            e.numeric("ballast_maximum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the maximum brightness value"),
            e.binary("device_mode", ea.ALL, "dimmer_on", "dimmer_off").withDescription("Allow the device to change brightness"),
            eLegrand.ledInDark(),
            eLegrand.ledIfOn(),
        ],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.light({configureReporting: true})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genBinaryInput", "lightingBallastCfg"]);
        },
    },
    {
        zigbeeModel: [" Connected outlet\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "067775/741811",
        vendor: "Legrand",
        description: "Power socket with power consumption monitoring",
        ota: true,
        fromZigbee: [fz.identify, fz.on_off, fz.electrical_measurement, fz.power_on_behavior, fzLegrand.cluster_fc01],
        toZigbee: [tz.on_off, tzLegrand.led_mode, tzLegrand.identify, tz.power_on_behavior],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [
            e.switch(),
            e.action(["identify"]),
            e.power(),
            e.power_apparent(),
            e.power_on_behavior(),
            eLegrand.identify(),
            eLegrand.ledInDark(),
            eLegrand.ledIfOn(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff", "haElectricalMeasurement"]);
            await reporting.onOff(endpoint);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);
            try {
                await reporting.apparentPower(endpoint);
            } catch {
                // Some version/firmware don't seem to support this.
                // https://github.com/Koenkk/zigbee2mqtt/issues/16732
            }
        },
    },
    {
        zigbeeModel: [" Micromodule switch\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "064888",
        vendor: "Legrand",
        description: "Wired micromodule switch",
        whiteLabel: [
            {vendor: "Legrand", description: "Micromodule switch", model: "199142"},
            {vendor: "BTicino", description: "Connected lighting micromodule", model: "3584C"},
        ],
        extend: [m.onOff()],
        ota: true,
        fromZigbee: [fz.identify],
        toZigbee: [tzLegrand.identify],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genBinaryInput"]);
        },
    },
    {
        // LED blinks RED when battery is low
        zigbeeModel: [" Master remote SW Home / Away\u0000\u0000"],
        model: "064873",
        vendor: "Legrand",
        description: "Home & away switch / master switch",
        whiteLabel: [{vendor: "BTicino", model: "LN4570CWI"}],
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}},
        fromZigbee: [fzLegrand.scenes, fzLegrand.master_switch_center, fz.battery, fzLegrand.stop_poll_on_checkin],
        toZigbee: [],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [e.battery(), e.action(["enter", "leave", "sleep", "wakeup", "center"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genPowerCfg"]);
        },
    },
    {
        zigbeeModel: [" Wired master SW Home / Away", "Wired master SW Home / Away"],
        model: "WNRL34",
        vendor: "Legrand",
        description: "Wired home & away switch",
        ota: true,
        fromZigbee: [fzLegrand.scenes],
        toZigbee: [],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [e.action(["enter", "leave", "sleep", "wakeup"])],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify"]);
        },
    },
    {
        zigbeeModel: [
            " 3 Phases power consumption module\u0000\u0000",
            " 3P power consumption module\u0000\u0000\u0000",
            " DIN 3Ph power consumption module",
            "3ph Smart shedder module",
        ],
        model: "412175",
        vendor: "Legrand",
        description: "DIN 3 Phases power consumption module",
        whiteLabel: [{vendor: "BTicino", description: "Connected DIN meter for three-phase", model: "F40T125A"}],
        ota: true,
        fromZigbee: [fz.identify, fz.metering, fz.electrical_measurement, fzLegrand.power_alarm, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.led_mode, tz.electrical_measurement_power, tzLegrand.power_alarm, tzLegrand.identify],
        extend: [legrandExtend.addLegrandDevicesCluster(), legrandExtend.addLegrandHaElectricalMeasurement()],
        exposes: [
            e.power().withAccess(ea.STATE_GET),
            e.power_phase_b().withAccess(ea.STATE_GET),
            e.power_phase_c().withAccess(ea.STATE_GET),
            e.power_apparent(),
            e.power_apparent_phase_b().withAccess(ea.STATE_GET),
            e.power_apparent_phase_c().withAccess(ea.STATE_GET),
            e.binary("power_alarm_active", ea.STATE, true, false),
            e.binary("power_alarm", ea.ALL, true, false).withDescription("Enable/disable the power alarm"),
        ],
        onEvent: async (event) => {
            /**
             * The DIN power consumption module loses the configure reporting
             * after device restart/powerloss.
             *
             * We reconfigure the reporting at deviceAnnounce.
             */
            if (event.type === "deviceAnnounce") {
                for (const endpoint of event.data.device.endpoints) {
                    for (const c of endpoint.configuredReportings) {
                        await endpoint.configureReporting(c.cluster.name, [
                            {
                                // @ts-expect-error dynamic, expected correct since already applied
                                attribute: c.attribute.name,
                                minimumReportInterval: c.minimumReportInterval,
                                maximumReportInterval: c.maximumReportInterval,
                                reportableChange: c.reportableChange,
                            },
                        ]);
                    }
                }
            }
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["haElectricalMeasurement", "genIdentify"]);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);
            // Read configuration values that are not sent periodically as well as current power (activePower).
            await endpoint.read("haElectricalMeasurement", ["activePower"]);
            try {
                await reporting.apparentPower(endpoint);
                await endpoint.read("haElectricalMeasurement", ["apparentPowerPhB"]);
                await endpoint.read("haElectricalMeasurement", ["apparentPowerPhC"]);
                await endpoint.read("haElectricalMeasurement", ["activePowerPhB"]);
                await endpoint.read("haElectricalMeasurement", ["activePowerPhC"]);
            } catch {
                // Some version/firmware don't seem to support this.
            }
            // Read configuration values that are not sent periodically.
            await endpoint.read("haElectricalMeasurement", [0xf000]);
            await endpoint.read<"haElectricalMeasurement", LegrandHaElectricalMeasurement>("haElectricalMeasurement", [
                "powerAlarmEnabled",
                "powerAlarmWhThreshold",
            ]);
        },
    },
    {
        zigbeeModel: [" DIN power consumption module\u0000\u0000", " DIN power consumption module", "Smart shedder module"],
        model: "412015",
        vendor: "Legrand",
        description: "DIN power consumption module",
        whiteLabel: [
            {vendor: "Legrand", description: "DIN power consumption module", model: "412172", fingerprint: [{modelID: " Smart shedder module"}]},
            {vendor: "BTicino", description: "DIN power consumption module", model: "FC80GCS", whiteLabelOf: "412172"},
            {vendor: "BTicino", description: "DIN power consumption module", model: "F20T60A"},
        ],
        ota: true,
        fromZigbee: [fz.identify, fz.metering, fz.electrical_measurement, fzLegrand.power_alarm, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.led_mode, tzLegrand.identify, tz.electrical_measurement_power, tzLegrand.power_alarm],
        extend: [legrandExtend.addLegrandDevicesCluster(), legrandExtend.addLegrandHaElectricalMeasurement()],
        exposes: [
            e.power().withAccess(ea.STATE_GET),
            e.power_apparent(),
            e.binary("power_alarm_active", ea.STATE, true, false),
            e.binary("power_alarm", ea.ALL, true, false).withDescription("Enable/disable the power alarm"),
        ],
        onEvent: async (event) => {
            /**
             * The DIN power consumption module loses the configure reporting
             * after device restart/powerloss.
             *
             * We reconfigure the reporting at deviceAnnounce.
             */
            if (event.type === "deviceAnnounce") {
                for (const endpoint of event.data.device.endpoints) {
                    for (const c of endpoint.configuredReportings) {
                        await endpoint.configureReporting(c.cluster.name, [
                            {
                                // @ts-expect-error dynamic, expected correct since already applied
                                attribute: c.attribute.name,
                                minimumReportInterval: c.minimumReportInterval,
                                maximumReportInterval: c.maximumReportInterval,
                                reportableChange: c.reportableChange,
                            },
                        ]);
                    }
                }
            }
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["haElectricalMeasurement", "genIdentify"]);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);
            await endpoint.read("haElectricalMeasurement", ["activePower"]);
            try {
                await reporting.apparentPower(endpoint);
                await endpoint.read("haElectricalMeasurement", ["apparentPower"]);
            } catch {
                // Some version/firmware don't seem to support this.
            }
            // Read configuration values that are not sent periodically.
            await endpoint.read("haElectricalMeasurement", [0xf000]);
            await endpoint.read<"haElectricalMeasurement", LegrandHaElectricalMeasurement>("haElectricalMeasurement", [
                "powerAlarmEnabled",
                "powerAlarmWhThreshold",
            ]);
        },
    },
    {
        zigbeeModel: ["Remote switch Wake up / Sleep"],
        model: "752189",
        vendor: "Legrand",
        description: "Night/day wireless switch",
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}},
        fromZigbee: [fzLegrand.scenes, fz.battery, fzLegrand.master_switch_center],
        toZigbee: [],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [e.battery(), e.action(["enter", "leave", "sleep", "wakeup", "center"])],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genPowerCfg"]);
        },
    },
    {
        fingerprint: [{modelID: "GreenPower_254", ieeeAddr: /^0x00000000005.....$/}],
        model: "ZLGP14/ZLGP15/ZLGP16",
        vendor: "Legrand",
        description: "Wireless and batteryless scenario switch (home arrival/departure, 1-4 switches, daytime day/night)",
        ota: false,
        fromZigbee: [fzLegrand.greenpower],
        toZigbee: [],
        exposes: [
            e.action([
                "home_arrival",
                "home_departure", // ZLGP14
                "press_1",
                "press_2",
                "press_3",
                "press_4", // ZLGP15
                "daytime_day",
                "daytime_night", // ZLGP16
            ]),
        ],
    },
    {
        fingerprint: [{modelID: "GreenPower_2", ieeeAddr: /^0x00000000005.....$/}],
        model: "ZLGP17/ZLGP18",
        vendor: "Legrand",
        description: "Wireless and batteryless (double) lighting control",
        ota: true,
        fromZigbee: [fzLegrand.greenpower],
        toZigbee: [],
        exposes: [e.action(["press_once", "press_twice"])],
    },
    {
        fingerprint: [{modelID: "GreenPower_3", ieeeAddr: /^0x00000000005.....$/}],
        model: "600087L",
        vendor: "Legrand",
        description: "Wireless and batteryless blind control switch",
        ota: true,
        fromZigbee: [fzLegrand.greenpower],
        toZigbee: [],
        exposes: [e.action(["stop", "up", "down"])],
    },
    {
        zigbeeModel: [" Cable outlet\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "064882",
        vendor: "Legrand",
        description: "Cable outlet with pilot wire and consumption measurement",
        ota: true,
        fromZigbee: [fzLegrand.cluster_fc01, fzLegrand.pilot_wire_mode, fz.on_off, fz.electrical_measurement, fz.power_on_behavior],
        toZigbee: [tzLegrand.legrand_device_mode, tzLegrand.pilot_wire_mode, tz.on_off, tz.electrical_measurement_power, tz.power_on_behavior],
        extend: [legrandExtend.addLegrandDevicesCluster(), legrandExtend.addLegrandDevices2Cluster()],
        exposes: [
            e.binary("device_mode", ea.ALL, "pilot_on", "pilot_off"),
            e.pilot_wire_mode(),
            e.switch().withState("state", true, "Works only when the pilot wire is deactivated"),
            e.power().withAccess(ea.STATE_GET),
            e.power_apparent(),
            e
                .power_on_behavior()
                .withDescription("Controls the behavior when the device is powered on. Works only when the pilot wire is deactivated"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "haElectricalMeasurement", "manuSpecificLegrandDevices2"]);
            await reporting.onOff(endpoint);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);
            await reporting.apparentPower(endpoint);
        },
    },
    {
        zigbeeModel: [" NLIS - Double light switch\u0000\u0000\u0000\u0000"],
        model: "067772",
        vendor: "Legrand",
        description: "Double wired switch with neutral",
        ota: true,
        fromZigbee: [fz.identify, fzLegrand.binary_input_on_off, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.identify, tzLegrand.led_mode],
        exposes: [eLegrand.ledInDark(), eLegrand.ledIfOn()],
        extend: [
            legrandExtend.addLegrandDevicesCluster(),
            m.deviceEndpoints({endpoints: {left: 2, right: 1}}),
            m.onOff({configureReporting: true, endpointNames: ["left", "right"]}),
        ],
    },
    {
        zigbeeModel: [" Mobile outlet\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "WNRR15/WNRR20",
        vendor: "Legrand",
        description: "Outlet with power consumption monitoring",
        ota: true,
        whiteLabel: [{vendor: "Legrand", description: "Mobile outlet", model: "064887"}],
        fromZigbee: [fz.identify, fz.on_off, fz.electrical_measurement, fz.power_on_behavior, fzLegrand.cluster_fc01],
        toZigbee: [tz.on_off, tzLegrand.led_mode, tzLegrand.identify, tz.power_on_behavior],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [
            e.switch(),
            e.action(["identify"]),
            e.power(),
            e.power_apparent(),
            e.power_on_behavior(),
            eLegrand.identify(),
            eLegrand.ledInDark(),
            eLegrand.ledIfOn(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff", "haElectricalMeasurement"]);
            await reporting.onOff(endpoint);
            await reporting.readEletricalMeasurementMultiplierDivisors(endpoint);
            await reporting.activePower(endpoint);
            try {
                await reporting.apparentPower(endpoint);
            } catch {
                // Some version/firmware don't seem to support this.
                // https://github.com/Koenkk/zigbee2mqtt/issues/16732
            }
        },
    },
    {
        zigbeeModel: ["Hospitality on off switch"],
        model: "WNAL10/WNRL10",
        vendor: "Legrand",
        description: "Smart switch with Netatmo",
        ota: true,
        fromZigbee: [fz.on_off, fzLegrand.binary_input_on_off, fzLegrand.cluster_fc01],
        toZigbee: [tz.on_off, tzLegrand.led_mode],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [e.switch(), eLegrand.ledInDark(), eLegrand.ledIfOn()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        zigbeeModel: ["Hospitality dimmer switch"],
        model: "WNAL50/WNRL50",
        vendor: "Legrand",
        description: "Smart dimmer switch with Netatmo",
        ota: true,
        fromZigbee: [fz.identify, fz.lighting_ballast_configuration, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.led_mode, tzLegrand.legrand_device_mode, tzLegrand.identify, tz.ballast_config],
        exposes: [
            e.numeric("ballast_minimum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the minimum brightness value"),
            e.numeric("ballast_maximum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the maximum brightness value"),
            e.binary("device_mode", ea.ALL, "dimmer_on", "dimmer_off").withDescription("Allow the device to change brightness"),
            eLegrand.ledInDark(),
            eLegrand.ledIfOn(),
        ],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.light({configureReporting: true})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genBinaryInput", "lightingBallastCfg"]);
        },
    },
    {
        // LED blinks RED when battery is low
        zigbeeModel: ["Remote dimmer switch"],
        model: "WNAL63",
        vendor: "Legrand",
        description: "Remote dimmer switch",
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}, publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fz.command_on, fz.command_off, fz.command_toggle, fz.command_move, fz.command_stop, fz.battery],
        toZigbee: [],
        exposes: [e.battery(), e.action(["identify", "on", "off", "toggle", "brightness_move_up", "brightness_move_down", "brightness_stop"])],
        onEvent: readInitialBatteryState,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff", "genLevelCtrl"]);
        },
    },
    {
        zigbeeModel: [" Centralized ventilation SW", " Centralized ventilation SW\u0000\u0000\u0000\u0000"],
        model: "067766",
        vendor: "Legrand",
        description: "Centralized ventilation switch",
        ota: true,
        fromZigbee: [fz.identify, fz.on_off, fz.power_on_behavior, fzLegrand.cluster_fc01],
        toZigbee: [tz.on_off, tzLegrand.led_mode, tzLegrand.identify, tz.power_on_behavior],
        extend: [legrandExtend.addLegrandDevicesCluster()],
        exposes: [e.switch(), e.action(["identify"]), eLegrand.ledInDark(), eLegrand.ledIfOn(), e.power_on_behavior()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        fingerprint: [
            {
                modelID: " Dimmer switch with neutral\u0000\u0000\u0000\u0000",
                manufacturerName:
                    " Legrand\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000",
            },
        ],
        model: "067797",
        vendor: "Legrand",
        description: "Dimmer switch with neutral",
        whiteLabel: [{vendor: "Legrand", model: "600090A"}],
        ota: true,
        fromZigbee: [fz.identify, fz.lighting_ballast_configuration, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.led_mode, tzLegrand.legrand_device_mode, tzLegrand.identify, tz.ballast_config, tzLegrand.light_state_device_mode_aware],
        exposes: [
            e.numeric("ballast_minimum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the minimum brightness value"),
            e.numeric("ballast_maximum_level", ea.ALL).withValueMin(1).withValueMax(254).withDescription("Specifies the maximum brightness value"),
            e.binary("device_mode", ea.ALL, "dimmer_on", "dimmer_off").withDescription("Allow the device to change brightness"),
            eLegrand.identify(),
            eLegrand.ledInDark(),
            eLegrand.ledIfOn(),
        ],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.light({configureReporting: true})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genBinaryInput", "genOnOff", "lightingBallastCfg"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        zigbeeModel: ["NLIS - Triple light switch"],
        model: "281506",
        vendor: "Legrand",
        description: "Triple light switch",
        ota: true,
        fromZigbee: [fz.identify, fzLegrand.binary_input_on_off, fzLegrand.cluster_fc01],
        toZigbee: [tzLegrand.identify, tzLegrand.led_mode],
        exposes: [eLegrand.ledInDark(), eLegrand.ledIfOn()],
        extend: [
            legrandExtend.addLegrandDevicesCluster(),
            m.deviceEndpoints({endpoints: {right: 1, center: 2, left: 3}}),
            m.onOff({configureReporting: true, endpointNames: ["right", "center", "left"]}),
        ],
    },
    {
        zigbeeModel: [" Wireless Color Dimmer\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "067767",
        vendor: "Legrand",
        description: "Wireless Color Ambiance Switch 067767/68/69 - 077710L",
        ota: true,
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}},
        fromZigbee: [fz.battery, fzLegrand.scenes],
        extend: [m.battery(), m.commandsOnOff(), m.commandsLevelCtrl()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "genOnOff", "genLevelCtrl", "genScenes"]);
        },
    },
    {
        zigbeeModel: [" Wired Scenes Command\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "WNRCB46WH",
        vendor: "Legrand",
        description: "Wired 4 scenes control",
        meta: {publishDuplicateTransaction: true},
        fromZigbee: [fz.identify, fzLocal.command_recall_by_groupid],
        toZigbee: [],
        exposes: [e.action(["identify", "button_1", "button_2", "button_3", "button_4"])],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genScenes"]);
        },
    },
    {
        zigbeeModel: ["Hospitality on off plug", "Hospitality on off plug\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "WNP10",
        vendor: "Legrand",
        description: "Smart plug-in switch with Netatmo",
        ota: true,
        fromZigbee: [fz.on_off, fzLegrand.binary_input_on_off, fzLegrand.cluster_fc01],
        toZigbee: [tz.on_off, tzLegrand.led_mode],
        extend: [legrandExtend.addLegrandDevicesCluster(), m.identify(), m.commandsOnOff()],
        exposes: [e.switch(), eLegrand.ledInDark(), eLegrand.ledIfOn()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genIdentify", "genOnOff", "genBinaryInput"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        zigbeeModel: [" MGSI - Indoor Sensor"],
        model: "CB0450",
        vendor: "Legrand",
        description: "Céliane with Netatmo indoor temperature and humidity sensor",
        extend: [
            m.temperature({reporting: {min: "1_MINUTE", max: 600, change: 10}}),
            m.humidity({reporting: {min: "1_MINUTE", max: 600, change: 100}}),
            m.battery({
                percentage: true,
                // batteryPercentageRemaining is UNSUPPORTED_ATTRIBUTE, the percentage is estimated from the voltage
                percentageReporting: false,
                voltage: true,
                // batteryVoltage is in units of 100 mV, a change of 1 = 0.1 V (the default of 10 would never trigger)
                voltageReporting: true,
                voltageReportingConfig: {min: "1_HOUR", max: 43200, change: 1},
                voltageToPercentage: "3V_2100",
            }),
        ],
    },
    {
        zigbeeModel: [" MGSC - Contact Sensor"],
        model: "069062",
        vendor: "Legrand",
        description: "Door and window contact sensor",
        extend: [
            m.binary({
                name: "contact",
                cluster: "genBinaryInput",
                attribute: "presentValue",
                valueOn: [false, 1],
                valueOff: [true, 0],
                description: "Indicates whether the contact is opened or closed",
                access: "STATE_GET",
                reporting: {min: "MIN", max: "MAX", change: 1},
            }),
            m.battery({
                percentage: true,
                percentageReporting: false,
                voltage: true,
                voltageReporting: false,
                voltageToPercentage: "3V_2100",
            }),
        ],
    },
    {
        // Leading space: the trimmed form catches any NUL-padded variant via normalizeModelID
        zigbeeModel: [" MGSO - Outdoor Sensor", "MGSO - Outdoor Sensor"],
        model: "069502L",
        vendor: "Legrand",
        description: "Outdoor illuminance sensor with solar panel, with Netatmo",
        // Temperature is not exposed: firmware 000f always reports msTemperatureMeasurement.measuredValue = 0x8000 (invalid).
        // Battery percentage is unsupported, only the voltage is available.
        extend: [
            m.illuminance({reporting: false}),
            m.battery({percentage: false, voltage: true, percentageReporting: false, voltageReporting: false}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            // The sensor only starts measuring illuminance once a reporting is configured (otherwise it stays at 0).
            // Sleepy end device, awake ~20 s after an announce or a short button press: configure the reportings first,
            // with an immediate send policy, and bind afterwards (a pending bind could use up the whole wake window).
            await endpoint.configureReporting(
                "msIlluminanceMeasurement",
                [{attribute: "measuredValue", minimumReportInterval: 10, maximumReportInterval: 300, reportableChange: 10}],
                {sendPolicy: "immediate"},
            );
            await endpoint.configureReporting(
                "genPowerCfg",
                [{attribute: "batteryVoltage", minimumReportInterval: 3600, maximumReportInterval: 43200, reportableChange: 1}],
                {sendPolicy: "immediate"},
            );
            await reporting.bind(endpoint, coordinatorEndpoint, ["msIlluminanceMeasurement", "genPowerCfg"]);
        },
    },
    {
        zigbeeModel: [" Dimmer switch w/o neutral rota"],
        model: "CN1408",
        vendor: "Legrand",
        description: "Céliane with Netatmo rotary dimmer with or without neutral, black",
        whiteLabel: [
            {vendor: "Legrand", model: "CB1408", description: "Céliane with Netatmo rotary dimmer with or without neutral, white"},
            {vendor: "Legrand", model: "CT1408", description: "Céliane with Netatmo rotary dimmer with or without neutral, titanium"},
        ],
        ota: true,
        // The Legrand cluster 0xFC01 is listed but answers UNSUPPORTED_CLUSTER (also with manufacturer code 0x1021):
        // no device_mode / LED options, unlike 067771 and 199182.
        extend: [m.identify(), m.light({configureReporting: true, levelConfig: {}}), m.lightingBallast()],
    },
        {
        zigbeeModel: [" NLJ - Garage door\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000"],
        model: "067696",
        vendor: "Legrand",
        description: "Garage door and gate control module with Netatmo (NLJ)",
        ota: true,
        extend: [m.windowCovering({controls: ["lift"]}), m.commandsWindowCovering(), m.identify()],
    },
];
