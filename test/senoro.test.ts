import {describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice} from "../src/index";
import type {Fz, KeyValueAny, Tz, Zh} from "../src/lib/types";
import {mockDevice, reportingItem} from "./utils";

function mockVitrum() {
    return mockDevice(
        {
            modelID: "vitrum_w1",
            manufacturerName: "Senoro",
            powerSource: "Battery",
            endpoints: [
                {ID: 2, inputClusters: ["genPowerCfg"]},
                {ID: 10, outputClusters: ["genOta"]},
                {ID: 16, inputClusters: ["ssIasZone"], inputClusterIDs: [0xfc00]},
                {ID: 101, inputClusters: ["genMultistateInput"], inputClusterIDs: [0xfc01]},
                {ID: 102, inputClusters: ["genAnalogInput"], inputClusterIDs: [0xfc02]},
                {ID: 103, inputClusterIDs: [0xfc03]},
                {ID: 107, inputClusters: ["genBinaryInput"]},
                {ID: 111, inputClusters: ["genBinaryInput"]},
            ],
        },
        "EndDevice",
    );
}

async function setup() {
    const device = mockVitrum();
    const definition = await findByDevice(device);
    const coordinator = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
    await definition.configure?.(device, coordinator, definition);
    return {device, definition, coordinator};
}

/** Encodes the frame as the device sends it and parses it back the way zigbee-herdsman does on receive */
function receive(device: Zh.Device, frame: Zcl.Frame): Zcl.Frame {
    const buffer = frame.toBuffer();
    return Zcl.Frame.fromBuffer(frame.cluster.ID, Zcl.Header.fromBuffer(buffer), buffer, device.customClusters);
}

function attributeReport(device: Zh.Device, cluster: string, payload: {attrId: number; dataType: number; attrData: unknown}[]) {
    const frame = Zcl.Frame.create(
        Zcl.FrameType.GLOBAL,
        Zcl.Direction.SERVER_TO_CLIENT,
        true,
        undefined,
        1,
        "report",
        cluster,
        payload,
        device.customClusters,
    );
    const parsed = receive(device, frame);
    const data: KeyValueAny = {};
    for (const {attrId, attrData} of parsed.payload as {attrId: number; attrData: unknown}[]) {
        const attribute = parsed.cluster.attributes[Object.keys(parsed.cluster.attributes).find((k) => parsed.cluster.attributes[k].ID === attrId)];
        data[attribute.name] = attrData;
    }
    return {cluster: parsed.cluster.name, data};
}

async function convertFromZigbee(device: Zh.Device, endpointId: number, type: string, cluster: string, data: KeyValueAny) {
    const definition = await findByDevice(device);
    const endpoint = device.getEndpoint(endpointId);
    const state: KeyValueAny = {};
    for (const converter of definition.fromZigbee.filter((c) => c.cluster === cluster && c.type.includes(type))) {
        const msg = {data, endpoint, device, meta: {}, groupID: 0, type, cluster, linkquality: 0} as unknown as Fz.Message;
        const meta = {state: {}, device, deviceExposesChanged: () => {}} as unknown as Fz.Meta;
        Object.assign(state, await converter.convert(definition, msg, () => {}, {}, meta));
    }
    return state;
}

async function convertSet(device: Zh.Device, endpointId: number, key: string, value: unknown) {
    const definition = await findByDevice(device);
    const endpoint = device.getEndpoint(endpointId);
    const converter = definition.toZigbee.find((c) => c.key.includes(key));
    const meta = {state: {}, device, message: {[key]: value}, mapped: definition, options: {}, endpoint_name: undefined} as unknown as Tz.Meta;
    vi.mocked(endpoint.write).mockClear();
    // Without an endpoint in the topic Zigbee2MQTT passes the first endpoint, the converter has to find the right one
    return {result: await converter.convertSet(device.endpoints[0], key, value, meta), write: vi.mocked(endpoint.write).mock.calls};
}

describe("Senoro Vitrum", () => {
    it("is matched by its model identifier and uses the Senoro.Win V2 entity names", async () => {
        const {definition} = await setup();

        expect(definition.model).toBe("Vitrum");
        expect(definition.vendor).toBe("Senoro");
        expect(definition.exposes.map((e) => e.property ?? e.name).sort()).toEqual([
            "alarm_1",
            "alarm_2",
            "alarm_ack",
            "alarm_duration",
            "alarm_siren_duration",
            "battery",
            "close_signal",
            "magnetic_status",
            "opening_state",
            "setup_mode",
            "vibration",
            "vibration_alarm_duration",
            "vibration_limit",
            "vibration_siren_duration",
            "voltage",
        ]);
    });

    it("adds the manufacturer clusters without a manufacturer code", async () => {
        const {device} = await setup();

        for (const [name, id] of [
            ["senoroAlarmCfg", 0xfc00],
            ["senoroWindowCfg", 0xfc01],
            ["senoroVibrationCfg", 0xfc02],
            ["senoroAlarmAck", 0xfc03],
        ] as const) {
            expect(device.customClusters[name].ID).toBe(id);
            expect(device.customClusters[name].manufacturerCode).toBeUndefined();
        }
    });

    it("configures binding and reporting as the firmware expects", async () => {
        const {device, coordinator} = await setup();
        const binds = (id: number) => vi.mocked(device.getEndpoint(id).bind).mock.calls.map(([cluster]) => cluster);
        const reporting = (id: number) => vi.mocked(device.getEndpoint(id).configureReporting).mock.calls;

        // m.battery binds once for the percentage and once for the voltage
        expect(binds(2)).toEqual(["genPowerCfg", "genPowerCfg"]);
        expect(reporting(2)).toEqual([
            ["genPowerCfg", [reportingItem("batteryPercentageRemaining", 0, 120, 1)]],
            ["genPowerCfg", [reportingItem("batteryVoltage", 0, 120, 1)]],
        ]);
        expect(binds(101)).toEqual(["genMultistateInput", "senoroWindowCfg"]);
        expect(reporting(101)).toEqual([
            ["genMultistateInput", [reportingItem("presentValue", 0, 120, 0)]],
            ["senoroWindowCfg", [reportingItem("windowClosedSignal", 0, 3600, 0)]],
        ]);
        expect(reporting(102)).toEqual([["genAnalogInput", [reportingItem("presentValue", 0, 120, 0)]]]);
        expect(reporting(107)).toEqual([["genBinaryInput", [reportingItem("presentValue", 0, 120, 0)]]]);
        expect(reporting(111)).toEqual([["genBinaryInput", [reportingItem("presentValue", 0, 120, 0)]]]);
        expect(vi.mocked(device.getEndpoint(2).bind).mock.calls[0][1]).toBe(coordinator);
    });

    it("parses reports of the manufacturer clusters", async () => {
        const {device} = await setup();

        const alarmCfg = attributeReport(device, "senoroAlarmCfg", [
            {attrId: 0x0000, dataType: Zcl.DataType.UINT16, attrData: 30},
            {attrId: 0x0001, dataType: Zcl.DataType.UINT16, attrData: 180},
            {attrId: 0x0002, dataType: Zcl.DataType.UINT16, attrData: 10},
            {attrId: 0x0003, dataType: Zcl.DataType.UINT16, attrData: 60},
        ]);
        expect(await convertFromZigbee(device, 16, "attributeReport", alarmCfg.cluster, alarmCfg.data)).toEqual({
            alarm_siren_duration: 30,
            alarm_duration: 180,
            vibration_siren_duration: 10,
            vibration_alarm_duration: 60,
        });

        const windowCfg = attributeReport(device, "senoroWindowCfg", [{attrId: 0x0000, dataType: Zcl.DataType.BOOLEAN, attrData: 1}]);
        expect(await convertFromZigbee(device, 101, "attributeReport", windowCfg.cluster, windowCfg.data)).toEqual({close_signal: true});

        const vibrationCfg = attributeReport(device, "senoroVibrationCfg", [{attrId: 0x0000, dataType: Zcl.DataType.UINT8, attrData: 40}]);
        expect(await convertFromZigbee(device, 102, "attributeReport", vibrationCfg.cluster, vibrationCfg.data)).toEqual({vibration_limit: 40});
    });

    it.each([
        [0, "closed"],
        [3, "unknown"],
        [4, "closed_estimated"],
        [6, "tilted_estimated"],
    ])("maps window state %i to %s", async (value, expected) => {
        const {device} = await setup();

        expect(await convertFromZigbee(device, 101, "attributeReport", "genMultistateInput", {presentValue: value})).toEqual({
            opening_state: expected,
        });
    });

    it("reports magnet and setup mode on their own endpoints", async () => {
        const {device} = await setup();

        expect(await convertFromZigbee(device, 111, "attributeReport", "genBinaryInput", {presentValue: 1})).toEqual({magnetic_status: true});
        expect(await convertFromZigbee(device, 107, "attributeReport", "genBinaryInput", {presentValue: 0})).toEqual({setup_mode: false});
    });

    it.each([
        [0b00, {alarm_1: false, alarm_2: false}],
        [0b01, {alarm_1: true, alarm_2: false}],
        [0b10, {alarm_1: false, alarm_2: true}],
    ])("splits zone status %i into break-in and vibration alarm", async (zoneStatus, expected) => {
        const {device} = await setup();
        const state = await convertFromZigbee(device, 16, "commandStatusChangeNotification", "ssIasZone", {zonestatus: zoneStatus});

        expect(state).toMatchObject(expected);
    });

    it("writes settings to the manufacturer clusters without a manufacturer code", async () => {
        const {device} = await setup();

        // No write options means no manufacturer code in the frame
        expect((await convertSet(device, 16, "alarm_siren_duration", 30)).write).toEqual([["senoroAlarmCfg", {sirenDuration: 30}, undefined]]);
        expect((await convertSet(device, 16, "vibration_alarm_duration", 60)).write).toEqual([["senoroAlarmCfg", {shockDuration: 60}, undefined]]);
        expect((await convertSet(device, 101, "close_signal", false)).write).toEqual([["senoroWindowCfg", {windowClosedSignal: 0}, undefined]]);
        expect((await convertSet(device, 102, "vibration_limit", 40)).write).toEqual([["senoroVibrationCfg", {vibrationLimit: 40}, undefined]]);
        expect((await convertSet(device, 103, "alarm_ack", "ack")).write).toEqual([["senoroAlarmAck", {alarmAck: 1}, undefined]]);
    });
});
