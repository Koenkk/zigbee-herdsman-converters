/**
 * AIRA CO2 sensor: Zigbee router with SCD41 (CO2, temperature, humidity) and child link stats.
 *
 * Sensors use standard clusters (msTemperature / msRelativeHumidity / msCO2).
 * Routing diagnostics use genAnalogInput (child_count, description = children table),
 * genAnalogOutput (neighbor_lqi_min), genMultistateInput (child_lqi_min),
 * genMultistateOutput (child_rssi_min).
 *
 * Cluster 0xFF00 (manuSpecificAir) mirrors co2/temp/hum for direct reads; no settings.
 * Bind and reporting are done by the firmware (to 0x0000:1), so configure is a no-op.
 */
import * as m from '../lib/modernExtend';
import {access, presets as e} from '../lib/exposes';
import {Zcl} from 'zigbee-herdsman';
import {logger} from '../lib/logger';
import {DefinitionWithExtend} from '../lib/types';

const NS = 'zhc:aira';
const log = logger;

const STATS_CLUSTER = 0xff00;
const POLL_SEC = 120;
const POLL_FULL_EVERY = 6;
const READ_GAP_MS = 300;
const POLL_GRACE_MS = 60000;
const POST_INTERVIEW_MS = 10000;
/** Reporting is configured by the firmware; Z2M configure only reads. */
const NO_Z2M_CONFIGURE = false;
const READ_FAST = {timeout: 4000, disableRecovery: true};

function isInterviewing(device) {
    return Boolean(device?.interviewing || device?.interviewCompleted === false);
}

function pollGraceActive(device) {
    const t = device.meta?.airaJoinAt;
    return typeof t === 'number' && Date.now() - t < POLL_GRACE_MS;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

/** modernExtend numeric: use fzConvert, not transform (otherwise assertNumber yields NaN). */
function fzLqiMin(property) {
    return (model, msg) => {
        if (!('presentValue' in msg.data)) return;
        const n = Number(msg.data.presentValue);
        if (!Number.isFinite(n) || n >= 255) return;
        return {[property]: n};
    };
}

function fzChildRssiMin() {
    return (model, msg) => {
        if (!('presentValue' in msg.data)) return;
        const n = Number(msg.data.presentValue);
        if (!Number.isFinite(n) || n === 127) return;
        const dbm = Math.round(n - 128);
        if (!Number.isFinite(dbm)) return;
        return {child_rssi_min: dbm};
    };
}

function decodeZclCharString(raw) {
    if (raw == null) return '';
    if (typeof raw === 'string') return raw;
    if (Buffer.isBuffer(raw)) {
        const len = raw[0] ?? 0;
        return raw.slice(1, 1 + len).toString('utf8');
    }
    if (Array.isArray(raw) && raw.length > 0) {
        const len = raw[0];
        return Buffer.from(raw.slice(1, 1 + len)).toString('utf8');
    }
    return '';
}

/** ZCL invalid markers (0x8000 / 0xFFFF / 0) must not be published as numbers. */
const fzTemperature = (model, msg) => {
    const v = Number(msg.data.measuredValue);
    if (!Number.isFinite(v) || v === -32768) return;
    return {temperature: v / 100};
};

const fzHumidity = (model, msg) => {
    const v = Number(msg.data.measuredValue);
    if (!Number.isFinite(v) || v === 65535) return;
    return {humidity: v / 100};
};

const fzCo2 = (model, msg) => {
    const v = Number(msg.data.measuredValue);
    if (!Number.isFinite(v) || v <= 0) return;
    return {co2: Math.round(v * 1000000)};
};

const linkStatsFromZigbee = {
    cluster: 'genAnalogInput',
    type: ['attributeReport', 'readResponse'],
    convert: (model, msg) => {
        const out = {};
        const count = Number(msg.data.presentValue);
        if (Number.isFinite(count)) out.child_count = count;
        const table = decodeZclCharString(msg.data.description);
        if (table) out.children_table = table;
        return Object.keys(out).length ? out : undefined;
    },
};

async function readClusters(ep, device, clusters) {
    for (const [cluster, attrs, opts] of clusters) {
        try {
            await ep.read(cluster, attrs, {...READ_FAST, ...opts});
        } catch (err) {
            const msg = String(err);
            if (!msg.includes('sendZclFrameToEndpointInternal')) {
                log.warning(`AIRA ${device.ieeeAddr}: read ${cluster} (${err})`, NS);
            }
        }
        await sleep(READ_GAP_MS);
    }
}

async function statsPoll(device) {
    if (device.meta.airaPollBusy || isInterviewing(device)) {
        return;
    }
    const ep = device.getEndpoint(1);
    if (!ep) return;

    device.meta.airaPollBusy = true;
    try {
        // Light poll: msCO2 only, the rest is reported by the firmware.
        await readClusters(ep, device, [['msCO2', ['measuredValue'], READ_FAST]]);

        const pollN = (device.meta.airaPollN = (device.meta.airaPollN || 0) + 1);
        if (pollN % POLL_FULL_EVERY !== 0) {
            return;
        }

        // Full poll: link stats. Skipped during the first POLL_GRACE_MS after join.
        if (pollGraceActive(device)) {
            return;
        }
        await readClusters(ep, device, [
            ['genAnalogInput', ['presentValue', 'description'], {}],
            ['genAnalogOutput', ['presentValue'], {}],
            ['genMultistateInput', ['presentValue'], {}],
            ['genMultistateOutput', ['presentValue'], {}],
        ]);
    } finally {
        device.meta.airaPollBusy = false;
    }
}

const definitions: DefinitionWithExtend[] = [{
    fingerprint: [{modelID: 'CO₂ sensor', manufacturerName: 'AIRA'}],
    zigbeeModel: ['CO₂ sensor'],
    model: 'AIRA-CO2-Sensor',
    vendor: 'AIRA',
    description: 'CO2 sensor (SCD41) with Zigbee router and child link stats',
    icon: 'https://raw.githubusercontent.com/Airalab-Rus/SCD41-ESP32C6-zigbee/main/homeassistant/device_icons/co2_sensor_transparent_512.png',
    // Frontend icon: public URL (device_icons is a local-only folder).
    icon: 'https://raw.githubusercontent.com/Airalab-Rus/SCD41-ESP32C6-zigbee/main/homeassistant/device_icons/co2_sensor_transparent_512.png',
    extend: [
        m.deviceAddCustomCluster('manuSpecificAir', manuSpecificAirCluster),
        m.temperature({reporting: NO_Z2M_CONFIGURE, access: 'STATE', fzConvert: fzTemperature}),
        m.humidity({reporting: NO_Z2M_CONFIGURE, access: 'STATE', fzConvert: fzHumidity}),
        m.co2({reporting: NO_Z2M_CONFIGURE, access: 'STATE', fzConvert: fzCo2}),
        m.numeric({
            name: 'child_count',
            cluster: 'genAnalogInput',
            attribute: 'presentValue',
            description: 'Number of direct child nodes',
            access: 'STATE',
            reporting: NO_Z2M_CONFIGURE,
            entityCategory: 'diagnostic',
        }),
        m.numeric({
            name: 'neighbor_lqi_min',
            cluster: 'genAnalogOutput',
            attribute: 'presentValue',
            description: 'Minimum neighbour LQI',
            access: 'STATE',
            valueMax: 254,
            entityCategory: 'diagnostic',
            fzConvert: fzLqiMin('neighbor_lqi_min'),
        }),
        m.numeric({
            name: 'child_lqi_min',
            cluster: 'genMultistateInput',
            attribute: 'presentValue',
            description: 'Minimum child LQI',
            access: 'STATE',
            valueMax: 254,
            entityCategory: 'diagnostic',
            fzConvert: fzLqiMin('child_lqi_min'),
        }),
        m.numeric({
            name: 'child_rssi_min',
            cluster: 'genMultistateOutput',
            attribute: 'presentValue',
            description: 'Child RSSI in dBm (value - 128)',
            access: 'STATE',
            entityCategory: 'diagnostic',
            fzConvert: fzChildRssiMin(),
        }),
        {
            isModernExtend: true,
            exposes: [
                e.text('children_table', access.STATE)
                    .withDescription('Children table (short:ieee:lqi:rssi;...)')
                    .withCategory('diagnostic'),
            ],
            fromZigbee: [],
        },
        m.poll({
            key: 'aira_poll',
            defaultIntervalSeconds: POLL_SEC,
            poll: (device) => statsPoll(device),
        }),
    ],
    fromZigbee: [linkStatsFromZigbee],
    toZigbee: [],
    onEvent: async (type, data, device) => {
        if (type === 'deviceJoined') {
            device.meta.airaJoinAt = Date.now();
            device.meta.airaPollN = 0;
            log.info(`AIRA ${device.ieeeAddr}: joined, poll grace ${POLL_GRACE_MS / 1000}s`, NS);
        }
        if (type === 'interviewCompleted') {
            device.meta.airaPollN = 0;
            await sleep(POST_INTERVIEW_MS);
            await statsPoll(device);
        }
    },
    ota: {manufacturerCode: 0x131b, imageType: 0x0001},
    configure: async (device) => {
        // Bind and reporting are done by the firmware; extends with reporting:false do not bind.
        log.info(`AIRA ${device.ieeeAddr}: configure skip (firmware bind 0x0000:1)`, NS);
    },
}];

export default definitions;
