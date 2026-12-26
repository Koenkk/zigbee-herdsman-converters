import * as fz from '../converters/fromZigbee';
import * as exposes from '../lib/exposes';
import * as reporting from '../lib/reporting';
import type {DefinitionWithExtend, Fz, Tz} from '../lib/types';
import * as utils from '../lib/utils';

const e = exposes.presets;
const ea = exposes.access;

interface PanelState {
    panelStatus: number;
    audibleNotif: number;
    alarmStatus: number;
    delayUntil: number;
}

const panelStore = new Map<string, PanelState>();

function getPanelState(entity: {deviceIeeeAddress?: string}): PanelState {
    const key = entity?.deviceIeeeAddress || 'default';
    let state = panelStore.get(key);
    if (!state) {
        state = {
            panelStatus: 0x00,
            audibleNotif: 0x00,
            alarmStatus: 0x00,
            delayUntil: 0,
        };
        panelStore.set(key, state);
    }
    return state;
}

const ARM_MODES: Record<string, number> = {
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

const ARM_NOTIFICATIONS: Record<string, number> = {
    disarm: 0x00,
    arm_day_zones: 0x01,
    arm_night_zones: 0x02,
    arm_all_zones: 0x03,
    invalid_code: 0x04,
    not_ready: 0x05,
    already_disarmed: 0x06,
};

const tzArmModeTc: Tz.Converter = {
    key: ['arm_mode'],
    convertSet: async (entity, key, value, meta) => {
        utils.assertEndpoint(entity);

        const val = value as {
            mode: string;
            transaction?: number;
            seconds?: number;
            // biome-ignore lint/style/useNamingConvention: MQTT payload property
            audible_notif?: number;
        };
        const mode = val.mode;
        const state = getPanelState(entity);

        // 1. Bevestiging naar keypad na fysiek intoetsen van een pincode (met transaction)
        if (val.transaction !== undefined) {
            const armNotification = ARM_NOTIFICATIONS[mode];
            if (armNotification === undefined) {
                throw new Error(`Unsupported arm notification mode: ${mode}`);
            }
            await entity.commandResponse(
                'ssIasAce',
                'armRsp',
                {armnotification: armNotification},
                {},
                val.transaction,
            );

            if (ARM_MODES[mode] !== undefined) {
                state.panelStatus = ARM_MODES[mode];
                state.delayUntil = 0;
                state.audibleNotif = 0;
                state.alarmStatus = 0;
            }
            return;
        }

        // 2. Statuswijziging vanuit Home Assistant
        let panelStatus = ARM_MODES[mode];
        if (panelStatus === undefined) {
            throw new Error(`Unsupported arm_mode: ${mode}`);
        }

        // TKA105 (Technicolor) negeert 0x04 (exit_delay) en gebruikt 0x0a (arming_away) voor aftel-biepen
        if (mode === 'exit_delay') {
            panelStatus = 0x0a;
        }

        const isDelay = mode === 'exit_delay' || mode === 'entry_delay' || mode === 'arming_away';
        const isAlarm = mode === 'in_alarm';

        const secondsRemain = val.seconds !== undefined ? Number(val.seconds) : isDelay ? 30 : 0;
        const audibleNotif = val.audible_notif !== undefined ? Number(val.audible_notif) : isDelay || isAlarm ? 1 : 0;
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

        return {state: {arm_mode: val}};
    },
};

const fzGetPanelStatusTc: Fz.Converter<'ssIasAce', undefined, ['commandGetPanelStatus']> = {
    cluster: 'ssIasAce',
    type: 'commandGetPanelStatus',
    convert: async (model, msg, publish, options, meta) => {
        const state = getPanelState(msg.endpoint);
        const secondsRemain = state.delayUntil > Date.now() ? Math.max(1, Math.round((state.delayUntil - Date.now()) / 1000)) : 0;

        const isDelayStatus = state.panelStatus === 0x04 || state.panelStatus === 0x05 || state.panelStatus === 0x0a;
        const audibleNotif = isDelayStatus && secondsRemain === 0 ? 0 : state.audibleNotif;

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

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ['TKA105', 'XHK1-TC'],
        model: 'XHK1-TC',
        vendor: 'Technicolor',
        description: 'Xfinity security keypad',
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
        ],
        toZigbee: [tzArmModeTc],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.occupancy(),
            e.battery_low(),
            e.tamper(),
            e.contact(),
            e.temperature(),
            e
                .composite('arm_mode', 'arm_mode', ea.SET)
                .withFeature(e.numeric('transaction', ea.SET).withDescription('Transaction number'))
                .withFeature(
                    e
                        .enum('mode', ea.SET, [
                            'disarm',
                            'arm_day_zones',
                            'arm_night_zones',
                            'arm_all_zones',
                            'exit_delay',
                            'entry_delay',
                            'not_ready',
                            'in_alarm',
                            'arming_stay',
                            'arming_night',
                            'arming_away',
                            'invalid_code',
                            'already_disarmed',
                        ])
                        .withDescription('Arm mode'),
                )
                .withFeature(e.numeric('seconds', ea.SET).withDescription('Delay seconds remaining (default 30)'))
                .withFeature(e.numeric('audible_notif', ea.SET).withDescription('Audible notification (0=mute, 1=default)')),
            e.action(['disarm', 'arm_day_zones', 'arm_night_zones', 'arm_all_zones', 'exit_delay', 'emergency', 'identify']),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const clusters = ['msTemperatureMeasurement', 'genPowerCfg', 'ssIasZone', 'ssIasAce'];
            await reporting.bind(endpoint, coordinatorEndpoint, clusters);
            await reporting.temperature(endpoint);
            await reporting.batteryVoltage(endpoint);
        },
    },
];
