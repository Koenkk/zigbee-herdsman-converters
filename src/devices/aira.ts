import * as m from '../lib/modernExtend';
import {Zcl} from 'zigbee-herdsman';
import type {DefinitionWithExtend} from '../lib/types';

/**
 * AIRA CO2 sensor: Zigbee router with SCD41 (CO2, temperature, humidity) and child link stats.
 *
 * Measurements travel over standard clusters; routing diagnostics use the analog/multistate
 * clusters and a read-only custom cluster 0xFF00 with the raw values.
 * Bind and reporting are configured by the firmware itself (to 0x0000:1), so `configure` is empty.
 */

const STATS_CLUSTER = 0xff00;
const POLL_SEC = 120;
const READ_GAP_MS = 300;

const manuSpecificAirCluster = {
    name: 'manuSpecificAir',
    ID: STATS_CLUSTER,
    attributes: {
        co2_ppm: {name: 'co2_ppm', ID: 0x0006, type: Zcl.DataType.UINT16},
        temperature_centi: {name: 'temperature_centi', ID: 0x0007, type: Zcl.DataType.INT16},
        humidity_centi: {name: 'humidity_centi', ID: 0x0008, type: Zcl.DataType.UINT16},
    },
    commands: {},
    commandsResponse: {},
};

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: [{modelID: 'CO₂ sensor', manufacturerName: 'AIRA'}],
        zigbeeModel: ['CO₂ sensor'],
        model: 'AIRA-CO2-Sensor',
        vendor: 'AIRA',
        description: 'CO2 sensor (SCD41) with Zigbee router and child link stats',
        extend: [
            m.deviceAddCustomCluster('manuSpecificAir', manuSpecificAirCluster),
            m.temperature({reporting: false, access: 'STATE'}),
            m.humidity({reporting: false, access: 'STATE'}),
            m.co2({reporting: false, access: 'STATE'}),
            m.numeric({
                name: 'child_count',
                cluster: 'genAnalogInput',
                attribute: 'presentValue',
                description: 'Number of direct child nodes',
                access: 'STATE',
                entityCategory: 'diagnostic',
                reporting: false,
            }),
            m.numeric({
                name: 'neighbor_lqi_min',
                cluster: 'genAnalogOutput',
                attribute: 'presentValue',
                description: 'Minimum neighbour LQI',
                access: 'STATE',
                entityCategory: 'diagnostic',
            }),
            m.numeric({
                name: 'child_lqi_min',
                cluster: 'genMultistateInput',
                attribute: 'presentValue',
                description: 'Minimum child LQI',
                access: 'STATE',
                entityCategory: 'diagnostic',
            }),
            m.numeric({
                name: 'child_rssi_min',
                cluster: 'genMultistateOutput',
                attribute: 'presentValue',
                description: 'Minimum child RSSI (dBm = value - 128)',
                access: 'STATE',
                entityCategory: 'diagnostic',
            }),
            m.poll({
                key: 'aira_poll',
                defaultIntervalSeconds: POLL_SEC,
                poll: async (device) => {
                    const endpoint = device.getEndpoint(1);
                    if (!endpoint) return;
                    const options = {timeout: 4000, disableRecovery: true};
                    const gap = async () => {
                        await new Promise((resolve) => setTimeout(resolve, READ_GAP_MS));
                    };
                    try {
                        await endpoint.read('msCO2', ['measuredValue'], options);
                    } catch {
                        // device may be busy, the next poll retries
                    }
                    await gap();
                    try {
                        await endpoint.read('genAnalogInput', ['presentValue', 'description'], options);
                        await gap();
                        await endpoint.read('genAnalogOutput', ['presentValue'], options);
                        await gap();
                        await endpoint.read('genMultistateInput', ['presentValue'], options);
                        await gap();
                        await endpoint.read('genMultistateOutput', ['presentValue'], options);
                    } catch {
                        // link stats are best-effort
                    }
                },
            }),
        ],
        configure: async () => {
            // Nothing to configure: the firmware binds and sets up reporting to the coordinator.
        },
    },
];
