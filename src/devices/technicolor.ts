import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as constants from "../lib/constants";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as globalStore from "../lib/store";
import type {DefinitionWithExtend, Tz} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

const tzLocal = {
    arm_mode: {
        key: ["arm_mode"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertObject(value, key);
            if (value.mode !== "exit_delay" || value.transaction != null) {
                return await tz.arm_mode.convertSet(entity, key, value, meta);
            }

            // Device ignores exit_delay, send arming_away with a countdown instead.
            utils.assertEndpoint(entity);
            const {delay = 0, audiblenotif = 0} = value;
            utils.assertNumber(delay, "delay");
            utils.assertNumber(audiblenotif, "audiblenotif");
            const panelstatus = utils.getKey(constants.armMode, "arming_away", undefined, Number);
            const secondsremain = Math.min(Math.round(delay), constants.iasMaxSecondsRemain);
            globalStore.putValue(entity, "panelStatus", panelstatus);
            globalStore.putValue(entity, "delayUntil", performance.now() + secondsremain * 1000);
            globalStore.putValue(entity, "audibleNotif", audiblenotif);
            await entity.commandResponse("ssIasAce", "panelStatusChanged", {panelstatus, secondsremain, audiblenotif, alarmstatus: 0});
        },
    } satisfies Tz.Converter,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["TKA105", "XHK1-TC"],
        model: "XHK1-TC",
        vendor: "Technicolor",
        description: "Xfinity security keypad",
        meta: {battery: {voltageToPercentage: "3V_2100"}},
        fromZigbee: [
            fz.command_arm_with_transaction,
            fz.command_emergency,
            fz.temperature,
            fz.battery,
            fz.ias_occupancy_alarm_1,
            fz.identify,
            fz.ias_contact_alarm_1,
            fz.ias_ace_occupancy_with_timeout,
        ],
        toZigbee: [tzLocal.arm_mode],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.occupancy(),
            e.battery_low(),
            e.tamper(),
            e.presence(),
            e.contact(),
            e.temperature(),
            e.numeric("action_code", ea.STATE).withDescription("Pin code introduced."),
            e.numeric("action_transaction", ea.STATE).withDescription("Last action transaction number."),
            e.text("action_zone", ea.STATE).withDescription("Alarm zone. Default value 0"),
            e.action(["disarm", "arm_day_zones", "identify", "arm_night_zones", "arm_all_zones", "exit_delay", "emergency"]),
            e
                .composite("arm_mode", "arm_mode", ea.SET)
                .withFeature(
                    e
                        .enum("mode", ea.SET, [...new Set([...Object.values(constants.armMode), ...Object.values(constants.armNotification)])])
                        .withDescription("Arm mode"),
                )
                .withFeature(
                    e.numeric("transaction", ea.SET).withDescription("Transaction number, only set this when responding to an action of the keypad"),
                )
                .withFeature(
                    e
                        .numeric("delay", ea.SET)
                        .withUnit("s")
                        .withValueMin(0)
                        .withValueMax(constants.iasMaxSecondsRemain)
                        .withDescription("Countdown for exit_delay and entry_delay"),
                )
                .withFeature(
                    e
                        .numeric("audiblenotif", ea.SET)
                        .withValueMin(0)
                        .withValueMax(255)
                        .withDescription("Audible notification (0 = mute, 1 = default)"),
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const clusters = ["msTemperatureMeasurement", "genPowerCfg", "ssIasZone", "ssIasAce", "genBasic", "genIdentify"];
            await reporting.bind(endpoint, coordinatorEndpoint, clusters);
            await reporting.temperature(endpoint);
            await reporting.batteryVoltage(endpoint);
        },
        extend: [m.iasGetPanelStatusResponse()],
    },
];
