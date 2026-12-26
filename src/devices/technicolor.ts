import * as fz from 'zigbee-herdsman-converters/converters/fromZigbee';
import {access, presets} from 'zigbee-herdsman-converters/lib/exposes';
import * as reporting from 'zigbee-herdsman-converters/lib/reporting';

const panelStore = new Map();

function getPanelState(entity) {
    const key = entity?.deviceIeeeAddress || 'default';
    if (!panelStore.has(key)) {
        panelStore.set(key, {
            panelStatus: 0x00,
            audibleNotif: 0x00,
            alarmStatus: 0x00,
            delayUntil: 0,
        });
    }
    return panelStore.get(key);
}

const ARM_MODES = {
    disarm: 0x00,
    arm_day_zones: 0x01,
    arm_night_zones: 0x02,
    arm_all_zones: 0x03,
    exit_delay: 0x04,
    entry_delay: 0x05,
    not_ready: 0x06,
    in_alarm: 0x07,
    arming_stay: 0x08,
    arming_night: 0x09,
    arming_away: 0x0a,
};

const ARM_NOTIFICATIONS = {
    disarm: 0x00,
    arm_day_zones: 0x01,
    arm_night_zones: 0x02,
    arm_all_zones: 0x03,
    invalid_code: 0x04,
    not_ready: 0x05,
    already_disarmed: 0x06,
};

const tzArmModeTc = {
    key: ['arm_mode'],
    convertSet: async (entity, key, value, meta) => {
        const mode = value.mode;
        const state = getPanelState(entity);

        if (value.transaction !== undefined) {
            const armNotification = ARM_NOTIFICATIONS[mode];
            if (armNotification === undefined) {
                throw new Error(`Unsupported arm notification mode: ${mode}`);
            }
            await entity.commandResponse(
                'ssIasAce',
                'armRsp',
                {armnotification: armNotification},
                {},
                value.transaction,
            );

            if (ARM_MODES[mode] !== undefined) {
                state.panelStatus = ARM_MODES[mode];
                state.delayUntil = 0;
                state.audibleNotif = 0;
                state.alarmStatus = 0;
            }
            return;
        }

        let panelStatus = ARM_MODES[mode];
        if (panelStatus === undefined) {
            throw new Error(`Unsupported arm_mode: ${mode}`);
        }

        if (mode === 'exit_delay') {
            panelStatus = 0x0a;
        }

        const isDelay = mode === 'exit_delay' || mode === 'entry_delay' || mode === 'arming_away';
        const isAlarm = mode === 'in_alarm';

        const secondsRemain = value.seconds !== undefined
            ? Number(value.seconds)
            : (isDelay ? 30 : 0);

        const audibleNotif = value.audible_notif !== undefined
            ? Number(value.audible_notif)
            : ((isDelay || isAlarm) ? 1 : 0);

        const alarmStatus = isAlarm ? 1 : 0;

        state.panelStatus = panelStatus;
        state.audibleNotif = audibleNotif;
        state.alarmStatus = alarmStatus;
        state.delayUntil = secondsRemain > 0 ? Date.now() + secondsRemain * 1000 : 0;

        const payload = {
            panelstatus: panelStatus,
            secondsremain: secondsRemain,
            audiblenotif: audibleNotif,
            alarmstatus: alarmStatus,
        };

        await entity.commandResponse('ssIasAce', 'panelStatusChanged', payload);

        return {state: {arm_mode: value}};
    },
};

const fzGetPanelStatusTc = {
    cluster: 'ssIasAce',
    type: 'commandGetPanelStatus',
    convert: async (model, msg, publish, options, meta) => {
        const state = getPanelState(msg.endpoint);
        const secondsRemain = state.delayUntil > Date.now()
            ? Math.max(1, Math.round((state.delayUntil - Date.now()) / 1000))
            : 0;

        const isDelayStatus =
            state.panelStatus === 0x04 ||
            state.panelStatus === 0x05 ||
            state.panelStatus === 0x0a;

        const audibleNotif = (isDelayStatus && secondsRemain === 0)
            ? 0
            : state.audibleNotif;

        const payload = {
            panelstatus: state.panelStatus,
            secondsremain: secondsRemain,
            audiblenotif: audibleNotif,
            alarmstatus: state.alarmStatus,
        };

        await msg.endpoint.commandResponse(
            'ssIasAce',
            'getPanelStatusRsp',
            payload,
            {},
            msg.meta.zclTransactionSequenceNumber,
        );
    },
};

export default {
    zigbeeModel: ['TKA105', 'XHK1-TC'],
    model: 'XHK1-TC',
    vendor: 'Technicolor',
    description: 'Xfinity security keypad (custom audio/delay fix)',
    meta: {battery: {voltageToPercentage: '3V_2100'}},
    fromZigbee: [
        fz.command_arm_with_transaction,
        fz.temperature,
        fz.battery,
        fz.ias_occupancy_alarm_1,
        fz.identify,
        fz.ias_contact_alarm_1,
        fz.command_emergency,
        fzGetPanelStatusTc,
    ].filter(Boolean),
    toZigbee: [tzArmModeTc],
    exposes: [
        presets.battery(),
        presets.battery_voltage(),
        presets.occupancy(),
        presets.battery_low(),
        presets.tamper(),
        presets.contact(),
        presets.temperature(),
        presets.composite('arm_mode', 'arm_mode', access.SET)
            .withFeature(presets.numeric('transaction', access.SET).withDescription('Transaction number'))
            .withFeature(
                presets.enum('mode', access.SET, [
                    'disarm', 'arm_day_zones', 'arm_night_zones', 'arm_all_zones',
                    'exit_delay', 'entry_delay', 'not_ready', 'in_alarm',
                    'arming_stay', 'arming_night', 'arming_away',
                    'invalid_code', 'already_disarmed',
                ]).withDescription('Arm mode'),
            )
            .withFeature(presets.numeric('seconds', access.SET).withDescription('Delay seconds remaining (default 30)'))
            .withFeature(presets.numeric('audible_notif', access.SET).withDescription('Audible notification (0=mute, 1=default)')),
        presets.action([
            'disarm', 'arm_day_zones', 'arm_night_zones', 'arm_all_zones',
            'exit_delay', 'emergency', 'identify',
        ]),
    ].filter(Boolean),
    configure: async (device, coordinatorEndpoint) => {
        const endpoint = device.getEndpoint(1);
        const clusters = ['msTemperatureMeasurement', 'genPowerCfg', 'ssIasZone', 'ssIasAce'];
        await reporting.bind(endpoint, coordinatorEndpoint, clusters);
        await reporting.temperature(endpoint);
        await reporting.batteryVoltage(endpoint);
    },
};
