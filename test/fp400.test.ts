import {afterEach, describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice} from "../src/index";
import {fp400} from "../src/lib/lumi";
import type {Definition, Fz, KeyValue, KeyValueAny, Zh} from "../src/lib/types";
import {mockDevice} from "./utils";

const hex = (value: string) => Buffer.from(value.replace(/\s/g, ""), "hex");

// Attribute-sync frames captured from real FP400s: passive capture of an Aqara M3 hub session in
// bobtekkk/aqara-fp400-zone-card, test/fixtures/fp400-attribute-sync.json.

// Position frames: Koenkk/zigbee2mqtt#33146 (firmware 60, Ember coordinator, cut at 80 bytes) and firmware 63 on Z-Stack.
const POSITIONS_CUT_AT_80_BYTES = hex(
    "1c5f11758b00004c0300" +
        "0900200029220029150129000029000021a00f300030fe2000" +
        "0900200129cfff290402290000290b0021d007300030fe2000" +
        "0900200229beff29010029000029000021d00730",
);
const POSITIONS_APP_63_THREE = hex(
    "1c5f11568b00004c0300" +
        "0900200029fdfe29e50029010029000021a00f300030fe2000" +
        "0900200129e6ff29880029630029200021d007300030fe2000" +
        "0900200529c3ff293c01291c00290f0021d007300030fe2000",
);

describe("FP400 codec", () => {
    describe("position events", () => {
        it("decodes a whole three-target frame", () => {
            expect(fp400.decodeTargets(POSITIONS_APP_63_THREE)).toStrictEqual([
                {id: 0, x: -259, y: 229, zone: 0},
                {id: 1, x: -26, y: 136, zone: 0},
                {id: 5, x: -61, y: 316, zone: 0},
            ]);
        });

        it("keeps every position of a frame an Ember coordinator cut at 80 bytes", () => {
            expect(fp400.decodeTargets(POSITIONS_CUT_AT_80_BYTES)).toStrictEqual([
                {id: 0, x: 34, y: 277, zone: 0},
                {id: 1, x: -49, y: 516, zone: 0},
                {id: 2, x: -66, y: 1, zone: undefined},
            ]);
        });

        it("decodes the native zone", () => {
            expect(fp400.decodeTargets(hex("1c5f11348b00004c010009002001293800296401290f00293b0021a00f300030fe2002"))).toStrictEqual([
                {id: 1, x: 56, y: 356, zone: 2},
            ]);
        });

        it("decodes an empty room", () => {
            expect(fp400.decodeTargets(hex("1c5f11758b00004c0000"))).toStrictEqual([]);
        });

        it.each([
            ["another event", "1c5f116f8b030000"],
            ["another element type", "1c5f11758b00004d0000"],
            ["an unknown field type", "1c5f11758b00004c0100090038"],
        ])("ignores %s", (_, frame) => {
            expect(fp400.decodeTargets(hex(frame))).toBeUndefined();
        });
    });

    describe("raw frames", () => {
        it("ignores anything but a buffer", () => {
            expect(fp400.parseFrame(undefined)).toBeUndefined();
            expect(fp400.parseFrame([0x1c, 0x5f, 0x11, 0x6f, 0x8b])).toBeUndefined();
        });
    });

    describe("attribute sync (0x8A)", () => {
        it.each([
            ["msOccupancySensing", "1c5f117b8a00001801", {occupancy: 1}],
            ["msOccupancySensing", "1c5f113d8a00001800", {occupancy: 0}],
            ["aqaraFp400Radar", "1c5f117d8a0200210100", {humanCount: 1}],
            ["aqaraFp400Radar", "1c5f113f8a0200210000", {humanCount: 0}],
            ["msIlluminanceMeasurement", "1c5f11248a0000210931", {measuredValue: 12553}],
            ["aqaraFp400Location", "1c5f11008a07003002", {activityState: 2}],
        ])("decodes the captured %s frame %s", (cluster, frame, expected) => {
            expect(fp400.decodeAttributeSync(cluster, hex(frame))).toStrictEqual(expected);
        });

        it.each([
            ["a truncated value", "aqaraFp400Radar", "1c5f117d8a02002101"],
            ["a truncated record", "aqaraFp400Radar", "1c5f117d8a0200"],
            ["no records", "aqaraFp400Radar", "1c5f117d8a"],
            ["an unknown attribute", "aqaraFp400Radar", "1c5f117d8a0300210100"],
            ["an unexpected type", "aqaraFp400Radar", "1c5f117d8a0200200100"],
            ["a cluster without known records", "aqaraFp400Config", "1c5f117d8a0200210100"],
            ["another manufacturer", "aqaraFp400Radar", "1c34127d8a0200210100"],
            ["an event instead", "aqaraFp400Radar", "1c5f117d8b0200210100"],
        ])("publishes nothing for %s", (_, cluster, frame) => {
            expect(fp400.decodeAttributeSync(cluster, hex(frame))).toBeUndefined();
        });
    });
});

type ReadMock = (cluster: string | number, attributes: (string | number)[]) => Promise<KeyValueAny>;

// Input clusters per endpoint, as attribute discovery found them on a real sensor (jcastro, Koenkk/zigbee2mqtt#33146).
const ROOM_CLUSTERS = [0x0000, 0x0003, 0x0040, 0x0080, 0x0406, 0xfc0a, 0xfc0b, 0xfc0c, 0xfcc0, 0xfcc1, 0xfcc3];
const ZONE_CLUSTERS = [0x0080, 0x0406, 0xfc0b];

let sensors = 0;

/** An FP400 with endpoints 1-10 and its own address; `reads` answers reads per endpoint. */
function sensor(reads: Record<number, ReadMock> = {}, applicationVersion?: number, zoneClusters = ZONE_CLUSTERS) {
    sensors++;
    return mockDevice({
        modelID: "lumi.models.4447_8295",
        applicationVersion,
        ieeeAddr: `0x00158d00fp400${sensors.toString().padStart(3, "0")}`,
        endpoints: Array.from({length: 10}, (_, i) => ({
            ID: i + 1,
            inputClusterIDs: i === 0 ? [...ROOM_CLUSTERS] : i === 1 ? [0x0400] : [...zoneClusters],
            read: reads[i + 1] ? vi.fn(reads[i + 1]) : undefined,
        })),
    });
}

/** Runs a message through every matching fromZigbee converter of the definition, as Zigbee2MQTT does. */
async function receive(device: Zh.Device, endpoint: number, cluster: string, type: string, data: unknown, options: KeyValue = {}) {
    const definition = await findByDevice(device);
    const publish = vi.fn();
    const msg = {device, endpoint: device.getEndpoint(endpoint), data, type, cluster, meta: {}} as unknown as Fz.Message<string>;
    const meta = {device, state: {}, deviceExposesChanged: vi.fn()};
    const state: KeyValueAny = {};
    for (const converter of definition.fromZigbee) {
        if (converter.cluster !== cluster || ![converter.type].flat().includes(type)) continue;
        Object.assign(state, await converter.convert(definition, msg, publish, options, meta));
    }
    return {state, publish};
}

/** Properties the definition exposes for `device`; for the documentation's dummy device when `device` is undefined. */
async function exposedProperties(device: Zh.Device | undefined, options: KeyValue = {}) {
    const definition = await findByDevice(device ?? sensor());
    const target = device ?? {isDummyDevice: true as const};
    const exposes = typeof definition.exposes === "function" ? definition.exposes(target, options) : definition.exposes;
    return exposes.map((expose) => expose.property);
}

/** Answers endpoint 1's read of the endpoints that carry zones with `zones()`, and any other read with nothing. */
const listing =
    (zones: () => number[]): ReadMock =>
    async (cluster, attributes) =>
        await Promise.resolve(attributes.includes("childEndpointList") ? {childEndpointList: zones()} : {});

/**
 * Binds endpoint 1's room presence to a coordinator, as pairing leaves a real sensor; herdsman resolves `binds` from its
 * database, which the mock does not have.
 */
function bindToCoordinator(device: Zh.Device) {
    const coordinator = mockDevice({modelID: "coordinator", ieeeAddr: "0x00124b00c00d1a70", endpoints: [{ID: 1}]}, "Coordinator");
    const coordinatorEndpoint = coordinator.getEndpoint(1);
    vi.spyOn(device.getEndpoint(1), "binds", "get").mockReturnValue([
        {cluster: Zcl.Utils.getCluster("msOccupancySensing"), target: coordinatorEndpoint},
    ]);
    return coordinatorEndpoint;
}

/** The maximum report intervals configured for occupancy on endpoint `id`, in order; 0xFFFF frees the entry. */
const occupancyReporting = (device: Zh.Device, id: number) =>
    vi
        .mocked(device.getEndpoint(id).configureReporting)
        .mock.calls.filter(([cluster]) => cluster === "msOccupancySensing")
        .map(([, items]) => items[0].maximumReportInterval);

describe("FP400 definition", () => {
    it("gives every settable property its own converter, as Zigbee2MQTT calls a converter once per message", async () => {
        // A shared converter would apply only the first of its keys in a message.
        const definition = await findByDevice(sensor());
        const exposes = typeof definition.exposes === "function" ? definition.exposes({isDummyDevice: true}, {}) : definition.exposes;
        // Zigbee2MQTT looks converters up by name; the zone endpoints repeat the room's names.
        const settable = [...new Set(exposes.filter((e) => e.access !== undefined && e.access & 2).map((e) => e.name))];
        expect(settable.length).toBeGreaterThan(10);
        const owner = new Map<unknown, string>();
        for (const property of settable) {
            const converter = definition.toZigbee.find((c) => c.key.includes(property));
            expect(converter, property).toBeDefined();
            expect(owner.get(converter), `${property} shares a converter with ${owner.get(converter)}`).toBeUndefined();
            owner.set(converter, property);
        }
    });

    describe("room", () => {
        it("exposes the sensor's tilt and limits", async () => {
            expect(await exposedProperties(sensor())).toEqual(
                expect.arrayContaining(["installation_status", "installation_angle", "absence_timeout_bounds"]),
            );
        });

        it("decodes the installation diagnostics", async () => {
            const data = {installationStatus: 3, installationAngle: 12};
            expect((await receive(sensor(), 1, "aqaraFp400Config", "readResponse", data)).state).toStrictEqual({
                installation_status: "side_facing_forward",
                installation_angle: 12,
            });
        });

        it("reports activity 0 as none: it comes with an empty room", async () => {
            const device = sensor();
            expect((await receive(device, 1, "aqaraFp400Location", "attributeReport", {activityState: 0})).state).toStrictEqual({
                activity_state: "none",
            });
            // The same as an attribute-sync frame, captured with the room empty (2026-11-11).
            expect((await receive(device, 1, "aqaraFp400Location", "raw", hex("1c5f11108a07003000"))).state).toMatchObject({
                activity_state: "none",
            });
        });

        it("decodes the absence-timeout bounds of the room only", async () => {
            const bounds = [10, 300, 10].map((elmVal) => ({elmType: Zcl.DataType.UINT16, elmVal}));
            expect((await receive(sensor(), 1, "msOccupancySensing", "readResponse", {4: bounds})).state).toMatchObject({
                absence_timeout_bounds: {minimum: 10, maximum: 300, default: 10},
            });
            expect((await receive(sensor(), 3, "msOccupancySensing", "readResponse", {4: bounds})).state).not.toHaveProperty(
                "absence_timeout_bounds",
            );
        });

        it("takes no room values from the zone endpoints, which report their zones' presence and count", async () => {
            // A sensor with zones (set up in the Aqara app, for example) reports them on endpoints 3-10.
            const device = sensor();
            for (const endpoint of [3, 10]) {
                const occupancy = await receive(device, endpoint, "msOccupancySensing", "attributeReport", {occupancy: 1});
                expect(occupancy.state).not.toHaveProperty("occupancy");
                const count = await receive(device, endpoint, "aqaraFp400Radar", "attributeReport", {humanCount: 2});
                expect(count.state).not.toHaveProperty("human_count");
            }
        });
    });

    describe("attribute sync (0x8A)", () => {
        it.each([
            [1, "msOccupancySensing", "1c5f117b8a00001801", {occupancy: 1}],
            [1, "aqaraFp400Radar", "1c5f117d8a0200210100", {humanCount: 1}],
            [2, "msIlluminanceMeasurement", "1c5f11248a0000210931", {measuredValue: 12553}],
            [1, "aqaraFp400Location", "1c5f11008a07003002", {activityState: 2}],
        ])("publishes endpoint %i %s like an attribute report", async (endpoint, cluster, frame, report) => {
            const device = sensor();
            const synced = (await receive(device, endpoint, cluster, "raw", hex(frame))).state;
            const reported = (await receive(device, endpoint, cluster, "attributeReport", report)).state;
            expect(Object.keys(synced).length).toBeGreaterThan(0);
            expect(synced).toStrictEqual(reported);
        });

        it("keeps the room count when a zone endpoint syncs its own count", async () => {
            expect((await receive(sensor(), 3, "aqaraFp400Radar", "raw", hex("1c5f113f8a0200210000"))).state).not.toHaveProperty("human_count");
        });

        it("publishes nothing from a truncated frame", async () => {
            expect((await receive(sensor(), 1, "aqaraFp400Radar", "raw", hex("1c5f117d8a02002101"))).state).toStrictEqual({});
        });
    });

    describe("settings", () => {
        /** An FP400 as Zigbee2MQTT sets it up: its own clusters added, so converters find endpoint 1 by cluster. */
        function withClusters(reads: Record<number, ReadMock> = {}) {
            const device = sensor(reads);
            for (const [name, cluster] of Object.entries(fp400.clusters)) device.addCustomCluster(name, cluster);
            return device;
        }
        async function set(device: Zh.Device, key: string, value: unknown) {
            const definition = await findByDevice(device);
            const converter = definition.toZigbee.find((c) => c.key.includes(key));
            // @ts-expect-error mock meta
            return await converter.convertSet(device.getEndpoint(1), key, value, {
                device,
                message: {[key]: value},
                options: {},
                state: {},
                mapped: definition,
            });
        }
        const SETTINGS = [
            "presence_sensitivity",
            "absence_timeout",
            "installation_mode",
            "side_installation",
            "installation_height",
            "human_count_enabled",
            "ai_high_precision",
            "ai_adaptive_sensitivity",
            "ai_entry_exit_recognition",
            "ai_interference_recognition",
            "coordinate_reverse",
            "detection_direction",
            "proximity_distance",
        ];

        it("exposes room presence, the light, people count, activity and every setting", async () => {
            expect(await exposedProperties(sensor())).toEqual(
                expect.arrayContaining([
                    "occupancy_1",
                    "illuminance_2",
                    "human_count",
                    "activity_state",
                    "targets",
                    "installation_height_min",
                    "installation_height_max",
                    "entry_exit_mask_hex",
                    "interference_mask_hex",
                    "edge_mask_hex",
                    "spatial_learning",
                    ...SETTINGS,
                ]),
            );
        });

        it("is versioned, so sensors paired under an older definition are configured again, and takes OTA updates", async () => {
            const definition = await findByDevice(sensor());
            expect(definition.version).toBe("0.0.1");
            expect(definition.ota).toBeTruthy();
        });

        it("writes the sensor's own clusters with its manufacturer code, and the standard ones without", async () => {
            const device = withClusters({1: async () => ({})});
            const writes = vi.mocked(device.getEndpoint(1).write);
            expect(await set(device, "installation_mode", "ceiling")).toMatchObject({state: {installation_mode: "ceiling"}});
            await set(device, "ai_high_precision", "ON");
            await set(device, "installation_height", 2100);
            await set(device, "presence_sensitivity", "high");
            await set(device, "absence_timeout", 0);
            expect(writes.mock.calls.map(([cluster, payload, options]) => [cluster, payload, options?.manufacturerCode])).toStrictEqual([
                ["aqaraFp400Config", {installationMode: 2}, 0x115f],
                ["aqaraFp400Config", {aiHighPrecision: 1}, 0x115f],
                ["aqaraFp400Config", {installationHeight: 2100}, 0x115f],
                ["aqaraFp400Sensitivity", {presenceSensitivity: 2}, undefined],
                ["msOccupancySensing", {3: {value: 0, type: Zcl.DataType.UINT16}}, undefined],
            ]);
            await expect(set(device, "proximity_distance", "very_near")).rejects.toThrow();
            expect(writes).toHaveBeenCalledTimes(5);
        });

        it.each([
            ["aqaraFp400Radar", {humanCount: 2}, {human_count: 2}],
            ["aqaraFp400Location", {activityState: 1}, {activity_state: "active"}],
            ["aqaraFp400Sensitivity", {presenceSensitivity: 1}, {presence_sensitivity: "medium"}],
            ["msOccupancySensing", {3: 45}, {absence_timeout: 45}],
            ["aqaraFp400Config", {sideInstallation: 2, coordinateReverse: 2}, {side_installation: "left_corner", coordinate_reverse: "auto"}],
        ])("reads %s for the room from endpoint 1 only: the zone endpoints repeat it with the zones' own values", async (cluster, data, expected) => {
            expect((await receive(sensor(), 1, cluster, "readResponse", data)).state).toMatchObject(expected);
            const zone = (await receive(sensor(), 4, cluster, "readResponse", data)).state;
            for (const key of Object.keys(expected)) expect(zone).not.toHaveProperty(key);
        });

        it("polls people count and activity every minute, and the light only while it has no reporting entry", async () => {
            vi.useFakeTimers();
            try {
                const answer = vi.fn(async () => ({}));
                const device = sensor({1: answer, 2: answer});
                const definition = await findByDevice(device);
                const polled = () => answer.mock.calls.map(([cluster, attributes]) => `${cluster}:${attributes}`);
                await definition.onEvent({type: "start", data: {device, state: {}, options: {}, deviceExposesChanged: vi.fn()}});
                await vi.advanceTimersByTimeAsync(60000);
                expect(polled()).toEqual(
                    expect.arrayContaining([
                        "aqaraFp400Radar:humanCount",
                        "aqaraFp400Location:activityState",
                        "msIlluminanceMeasurement:measuredValue",
                    ]),
                );
                answer.mockClear();
                device.meta.fp400ReportedEndpoints = [3, 2];
                await vi.advanceTimersByTimeAsync(60000);
                expect(polled()).toEqual(expect.arrayContaining(["aqaraFp400Radar:humanCount"]));
                expect(polled()).not.toContain("msIlluminanceMeasurement:measuredValue");
                await definition.onEvent({type: "stop", data: {ieeeAddr: device.ieeeAddr}});
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe("tracking", () => {
        const EMPTY_ROOM = hex("1c5f11758b00004c0000");
        const track = async (device: Zh.Device, frame: Buffer, options: KeyValue = {tracking: true}, endpoint = 1) =>
            (await receive(device, endpoint, "aqaraFp400Location", "raw", frame, options)).state;

        afterEach(() => {
            vi.useRealTimers();
        });

        it("publishes the positions of the tracked targets from the room, while the tracking option is on", async () => {
            expect((await track(sensor(), POSITIONS_APP_63_THREE)).targets).toHaveLength(3);
            expect(await track(sensor(), POSITIONS_APP_63_THREE, {})).toStrictEqual({});
            expect(await track(sensor(), POSITIONS_APP_63_THREE, {tracking: true}, 3)).toStrictEqual({});
        });

        it("publishes once a second at most, and a new number of targets at once", async () => {
            vi.useFakeTimers();
            const device = sensor();
            expect(await track(device, POSITIONS_APP_63_THREE)).toHaveProperty("targets");
            vi.advanceTimersByTime(500);
            expect(await track(device, POSITIONS_APP_63_THREE)).toStrictEqual({});
            expect(await track(device, EMPTY_ROOM)).toStrictEqual({targets: []});
            vi.advanceTimersByTime(999);
            expect(await track(device, EMPTY_ROOM)).toStrictEqual({});
            vi.advanceTimersByTime(1);
            expect(await track(device, EMPTY_ROOM)).toStrictEqual({targets: []});
        });

        it("subscribes to the positions every minute while the tracking option is on", async () => {
            vi.useFakeTimers();
            const device = sensor();
            const definition = await findByDevice(device);
            const subscriptions = () =>
                vi.mocked(device.getEndpoint(1).command).mock.calls.filter(([, command]) => command === "subscribeLocationData");
            const base = {device, state: {}, deviceExposesChanged: vi.fn()};
            await definition.onEvent({type: "start", data: {...base, options: {}}});
            await vi.advanceTimersByTimeAsync(60000);
            expect(subscriptions()).toHaveLength(0);
            await definition.onEvent({type: "deviceOptionsChanged", data: {...base, options: {tracking: true}, from: {}, to: {tracking: true}}});
            for (const count of [1, 2, 3]) {
                await vi.advanceTimersByTimeAsync(60000);
                expect(subscriptions()).toHaveLength(count);
            }
            expect(subscriptions()[0]).toStrictEqual(["aqaraFp400Location", "subscribeLocationData", {timeout: 180}, {manufacturerCode: 0x115f}]);
            await definition.onEvent({type: "deviceOptionsChanged", data: {...base, options: {}, from: {tracking: true}, to: {}}});
            await vi.advanceTimersByTimeAsync(120000);
            expect(subscriptions()).toHaveLength(3);
            await definition.onEvent({type: "stop", data: {ieeeAddr: device.ieeeAddr}});
        });
    });

    describe("software zones", () => {
        const zones = [
            {x_min: -100, x_max: 0, y_min: 100, y_max: 400},
            {x_min: 0, x_max: 300, y_min: 0, y_max: 300},
        ];

        it("exposes a zone's occupancy and count for each zone set", async () => {
            expect(await exposedProperties(sensor(), {software_zones: zones})).toEqual(
                expect.arrayContaining(["software_zone_1_occupancy", "software_zone_1_count", "software_zone_2_occupancy", "software_zone_2_count"]),
            );
            expect(await exposedProperties(sensor())).not.toContain("software_zone_1_occupancy");
        });

        it("counts the targets in each zone, from the room only", async () => {
            const count = async (endpoint: number) =>
                (await receive(sensor(), endpoint, "aqaraFp400Location", "raw", POSITIONS_APP_63_THREE, {software_zones: zones})).state;
            expect(await count(1)).toStrictEqual({
                software_zone_1_occupancy: true,
                software_zone_1_count: 2,
                software_zone_2_occupancy: false,
                software_zone_2_count: 0,
            });
            expect(await count(3)).toStrictEqual({});
        });
    });

    describe("movement", () => {
        it.each([
            [1, "1c5f11078b000000", "enter"],
            [1, "1c5f11078b00003007", "away"],
            // Captured from zone endpoints on firmware 63.
            [3, "1c5f114c8b000001", "leave_3"],
            [4, "1c5f11498b000006", "approach_4"],
        ])("publishes endpoint %s frame %s as %s", async (endpoint, frame, action) => {
            expect((await receive(sensor(), endpoint, "aqaraFp400Radar", "raw", hex(frame))).state).toStrictEqual({action});
        });

        it.each([
            [1, "1c5f11078b000009"],
            [1, "1c5f11078b030000"],
            [2, "1c5f11078b000006"],
        ])("ignores endpoint %s frame %s", async (endpoint, frame) => {
            expect((await receive(sensor(), endpoint, "aqaraFp400Radar", "raw", hex(frame))).state).toStrictEqual({});
        });
    });

    describe("restoring settings", () => {
        const configNames = Object.fromEntries(Object.values(fp400.clusters.aqaraFp400Config.attributes).map((a) => [a.ID, a.name]));
        const names: Record<string, Record<number, string>> = {
            aqaraFp400Config: configNames,
            aqaraFp400Sensitivity: {0: "presenceSensitivity"},
            msOccupancySensing: {0: "occupancy"},
        };
        const ids = (cluster: string) => Object.fromEntries(Object.entries(names[cluster]).map(([id, name]) => [name, Number(id)]));
        const MASK = `80${"00".repeat(39)}`;
        const OTHER_MASK = `01${"00".repeat(39)}`;

        /** A sensor holding `values` per cluster and attribute ID, answering reads like herdsman (names where known). */
        function rememberingSensor(values: Record<string, Record<number, unknown>>) {
            const device = sensor({
                1: (cluster, attributes) => {
                    const known = values[cluster as string] ?? {};
                    const key = (a: string | number) => (typeof a === "number" ? a : ids(cluster as string)[a]);
                    return Promise.resolve(
                        Object.fromEntries(
                            attributes
                                .filter((a) => known[key(a)] !== undefined)
                                .map((a) => [names[cluster as string]?.[key(a)] ?? a, known[key(a)]]),
                        ),
                    );
                },
            });
            // As Zigbee2MQTT adds them at start, for converters that look for the endpoint with the cluster.
            for (const [name, cluster] of Object.entries(fp400.clusters)) device.addCustomCluster(name, cluster);
            vi.mocked(device.getEndpoint(1).write).mockImplementation((cluster, payload) => {
                for (const [attribute, value] of Object.entries(payload as KeyValueAny)) {
                    const id = /^\d+$/.test(attribute) ? Number(attribute) : ids(cluster as string)[attribute];
                    values[cluster as string][id] = isRaw(value) ? value.value : value;
                }
                return Promise.resolve();
            });
            vi.spyOn(device, "interviewState", "get").mockReturnValue("SUCCESSFUL" as never);
            return device;
        }
        const isRaw = (value: unknown): value is {value: unknown} =>
            typeof value === "object" && value !== null && "type" in value && "value" in value;
        /** What a sensor that lost its settings reports. */
        const wiped = () => ({
            aqaraFp400Config: {
                0: 0,
                2: 0,
                4: 0,
                35: 1,
                41: 0,
                42: 0,
                43: 0,
                44: 0,
                45: 0,
                46: 0,
                47: 0,
                18: Buffer.alloc(0),
                19: Buffer.alloc(0),
                20: Buffer.alloc(0),
            },
            aqaraFp400Sensitivity: {0: 1},
            msOccupancySensing: {3: 30},
        });
        async function set(device: Zh.Device, key: string, value: unknown) {
            const definition = await findByDevice(device);
            const converter = definition.toZigbee.find((c) => c.key.includes(key));
            // @ts-expect-error mock meta
            return await converter.convertSet(device.getEndpoint(1), key, value, {
                device,
                message: {[key]: value},
                options: {},
                state: {},
                mapped: definition,
            });
        }

        afterEach(() => {
            vi.useRealTimers();
        });

        it("keeps each setting once the sensor confirms it", async () => {
            const values = wiped();
            const device = rememberingSensor(values);
            await set(device, "installation_mode", "ceiling");
            await set(device, "installation_height", 2400);
            await set(device, "presence_sensitivity", "high");
            await set(device, "absence_timeout", 60);
            await set(device, "edge_mask_hex", MASK);
            expect(device.meta.fp400Kept).toStrictEqual({
                installation_mode: 2,
                installation_height: 2400,
                presence_sensitivity: 2,
                absence_timeout: 60,
                edge_mask_hex: MASK,
            });
        });

        it("drops a setting it could not read back rather than keep an old value", async () => {
            const device = rememberingSensor(wiped());
            device.meta.fp400Kept = {installation_height: 2000};
            vi.mocked(device.getEndpoint(1).read).mockRejectedValueOnce(new Error("timeout"));
            await set(device, "installation_height", 2400);
            expect(device.meta.fp400Kept).toStrictEqual({});
        });

        it("puts back what the sensor lost, an area only when the sensor's is empty", async () => {
            const values = wiped();
            values.aqaraFp400Config[0x13] = Buffer.from(OTHER_MASK, "hex");
            const device = rememberingSensor(values);
            device.meta.fp400Kept = {
                installation_mode: 1,
                installation_height: 2400,
                presence_sensitivity: 2,
                absence_timeout: 60,
                edge_mask_hex: MASK,
                interference_mask_hex: MASK,
            };
            expect(await fp400.restoreSettings(device)).toStrictEqual({
                restored: ["installation_mode", "installation_height", "presence_sensitivity", "absence_timeout", "edge_mask_hex"],
                failed: [],
                unsupported: [],
            });
            expect(values.aqaraFp400Config[0x00]).toBe(1);
            expect(values.aqaraFp400Config[0x04]).toBe(2400);
            expect(values.aqaraFp400Sensitivity[0]).toBe(2);
            expect(values.msOccupancySensing[3]).toBe(60);
            expect(values.aqaraFp400Config[0x14]).toStrictEqual(Buffer.from(MASK, "hex"));
            // The sensor's own recognition may have changed this one since.
            expect(values.aqaraFp400Config[0x13]).toStrictEqual(Buffer.from(OTHER_MASK, "hex"));
            // Takes over the rest, but nothing a wiped sensor reports as unset.
            expect(device.meta.fp400Kept).toMatchObject({human_count_enabled: 1, coordinate_reverse: 0, interference_mask_hex: MASK});
            expect(device.meta.fp400Kept).not.toHaveProperty("side_installation");
            expect(device.meta.fp400Kept).not.toHaveProperty("entry_exit_mask_hex");
            expect(await fp400.restoreSettings(device)).toStrictEqual({restored: [], failed: [], unsupported: []});
        });

        it("tells a setting the firmware lacks from a sensor that does not answer", async () => {
            const values = wiped();
            delete values.aqaraFp400Config[0x2f];
            const device = rememberingSensor(values);
            device.meta.fp400Kept = {proximity_distance: 2};
            expect(await fp400.restoreSettings(device)).toMatchObject({unsupported: ["proximity_distance"], failed: []});
            vi.mocked(device.getEndpoint(1).read).mockRejectedValueOnce(new Error("timeout"));
            await expect(fp400.restoreSettings(device)).rejects.toThrow("timeout");
        });

        it("checks after the sensor powers up, and again later while it does not answer", async () => {
            vi.useFakeTimers();
            const device = rememberingSensor(wiped());
            device.meta.fp400Kept = {installation_height: 2400};
            const definition = await findByDevice(device);
            const {publish} = await receive(device, 1, "msOccupancySensing", "attributeReport", {occupancy: 1});
            const reads = vi.mocked(device.getEndpoint(1).read);
            reads.mockRejectedValueOnce(new Error("timeout"));
            await definition.onEvent({type: "deviceAnnounce", data: {device, state: {}, options: {}, deviceExposesChanged: vi.fn()}});
            await vi.advanceTimersByTimeAsync(10000);
            expect(publish).toHaveBeenLastCalledWith({restore_status: "pending", restore_error: "the sensor did not answer (timeout)"});
            await vi.advanceTimersByTimeAsync(10000);
            expect(publish).toHaveBeenLastCalledWith({restore_status: "complete", restore_error: ""});
            expect(device.getEndpoint(1).write).toHaveBeenCalledWith(
                "aqaraFp400Config",
                {4: {value: 2400, type: Zcl.DataType.UINT16}},
                {manufacturerCode: 0x115f},
            );
            // The next power-up finds nothing to put back.
            const writes = vi.mocked(device.getEndpoint(1).write).mock.calls.length;
            await definition.onEvent({type: "deviceAnnounce", data: {device, state: {}, options: {}, deviceExposesChanged: vi.fn()}});
            await vi.advanceTimersByTimeAsync(10000);
            expect(reads.mock.calls.length).toBeGreaterThan(6);
            expect(vi.mocked(device.getEndpoint(1).write).mock.calls).toHaveLength(writes);
            await definition.onEvent({type: "stop", data: {ieeeAddr: device.ieeeAddr}});
        });

        it("adds the restore status to the state once, without a get", async () => {
            const device = sensor();
            expect(await exposedProperties(device)).toEqual(expect.arrayContaining(["restore_status", "restore_error"]));
            const {state} = await receive(device, 1, "msOccupancySensing", "attributeReport", {occupancy: 1});
            expect(state).toMatchObject({restore_status: "pending", restore_error: ""});
            const definition = await findByDevice(device);
            const msg = {device, endpoint: device.getEndpoint(1), data: {occupancy: 0}, type: "attributeReport", cluster: "msOccupancySensing"};
            const known = {restore_status: "complete", restore_error: ""};
            const results = await Promise.all(
                definition.fromZigbee
                    .filter((c) => c.cluster === "msOccupancySensing")
                    // @ts-expect-error mock message
                    .map((c) => c.convert(definition, msg, vi.fn(), {}, {device, state: known, deviceExposesChanged: vi.fn()})),
            );
            expect(Object.keys(Object.assign({}, ...results))).not.toEqual(expect.arrayContaining(["restore_status"]));
        });

        it("leaves a sensor that is still being interviewed alone", async () => {
            vi.useFakeTimers();
            const device = rememberingSensor(wiped());
            vi.spyOn(device, "interviewState", "get").mockReturnValue("IN_PROGRESS" as never);
            const definition = await findByDevice(device);
            await definition.onEvent({type: "deviceAnnounce", data: {device, state: {}, options: {}, deviceExposesChanged: vi.fn()}});
            await vi.advanceTimersByTimeAsync(60000);
            expect(device.getEndpoint(1).read).not.toHaveBeenCalled();
        });
    });

    describe("configure", () => {
        const coordinator = () => mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
        const configure = async (device: Zh.Device) => {
            const definition: Definition = await findByDevice(device);
            await definition.configure(device, coordinator(), definition);
        };

        it("sends the pairing initialisation with the manufacturer code", async () => {
            const device = sensor();
            await configure(device);
            expect(device.getEndpoint(1).write).toHaveBeenCalledWith(
                0xfcc0,
                {160: {value: 1, type: Zcl.DataType.UINT8}},
                {manufacturerCode: 0x115f, disableDefaultResponse: false},
            );
        });

        it("still configures when the pairing initialisation fails", async () => {
            const device = sensor();
            vi.mocked(device.getEndpoint(1).write).mockRejectedValue(new Error("Timeout"));
            await expect(configure(device)).resolves.toBeUndefined();
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2]);
        });

        it("has the light report by itself", async () => {
            const device = sensor();
            await configure(device);
            expect(device.getEndpoint(2).bind).toHaveBeenCalledWith("msIlluminanceMeasurement", expect.anything());
            expect(device.getEndpoint(2).configureReporting).toHaveBeenCalledWith("msIlluminanceMeasurement", [
                {attribute: "measuredValue", minimumReportInterval: 10, maximumReportInterval: 3600, reportableChange: 5},
            ]);
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2]);
        });

        it("reads the room's attributes on endpoint 1 only, though firmware 63 repeats their clusters on the zone endpoints", async () => {
            // Firmware 63 also has 0xFC0C on endpoints 3-10; a new sensor's configure timed out reading it on 8 and 9.
            const device = sensor({}, 63, [...ZONE_CLUSTERS, 0xfc0c]);
            await configure(device);
            const room =
                /^(aqaraFp400Location:activityState|aqaraFp400Radar:humanCount|aqaraFp400Sensitivity:presenceSensitivity|msOccupancySensing:3)$/;
            const reads = (id: number) =>
                vi
                    .mocked(device.getEndpoint(id).read)
                    .mock.calls.map(([cluster, attributes]) => `${cluster}:${attributes}`)
                    .filter((read) => room.test(read));
            expect(reads(1).sort()).toStrictEqual([
                "aqaraFp400Location:activityState",
                "aqaraFp400Radar:humanCount",
                "aqaraFp400Sensitivity:presenceSensitivity",
                "msOccupancySensing:3",
            ]);
            for (const id of [3, 4, 5, 6, 7, 8, 9, 10]) expect(reads(id), `endpoint ${id}`).toStrictEqual([]);
        });

        it("tells herdsman not to answer the sensor's frames with default responses", async () => {
            const device = sensor();
            const definition = await findByDevice(device);
            expect(device.skipDefaultResponse).toBe(false);
            await definition.onEvent({type: "start", data: {device, state: {}, deviceExposesChanged: vi.fn(), options: {}}});
            expect(device.skipDefaultResponse).toBe(true);
            await definition.onEvent({type: "stop", data: {ieeeAddr: device.ieeeAddr}});
        });

        it("polls what does not fit the reporting table", async () => {
            const device = sensor();
            vi.mocked(device.getEndpoint(2).configureReporting).mockRejectedValue(new Error("Status 'INSUFFICIENT_SPACE'"));
            await expect(configure(device)).resolves.toBeUndefined();
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([]);
        });

        it("gives the zones the sensor has the entries room presence and the light leave", async () => {
            const device = sensor({1: listing(() => [3, 5])});
            await configure(device);
            for (const id of [3, 5]) {
                expect(device.getEndpoint(id).bind).toHaveBeenCalledWith("msOccupancySensing", expect.anything());
                expect(device.getEndpoint(id).configureReporting).toHaveBeenCalledWith("msOccupancySensing", [
                    {attribute: "occupancy", minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 0},
                ]);
            }
            for (const id of [4, 6, 7, 8, 9, 10]) expect(device.getEndpoint(id).configureReporting, `endpoint ${id}`).not.toHaveBeenCalled();
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2, 3, 5]);
            expect(device.meta.fp400ReportingZones).toStrictEqual([3, 5]);
        });

        it("polls the zones that do not fit the reporting table", async () => {
            const device = sensor({1: listing(() => [3, 4, 5, 6])});
            vi.mocked(device.getEndpoint(6).configureReporting).mockRejectedValue(new Error("Status 'INSUFFICIENT_SPACE'"));
            await configure(device);
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2, 3, 4, 5]);
        });

        it("frees the entry of an endpoint that no longer carries a zone", async () => {
            const device = sensor({1: listing(() => [3])});
            device.meta.fp400ReportedEndpoints = [2, 3, 4];
            await configure(device);
            expect(occupancyReporting(device, 4)).toStrictEqual([0xffff]);
            expect(occupancyReporting(device, 3)).toStrictEqual([3600]);
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2, 3]);
        });

        it("leaves the zones' entries alone when it cannot tell which endpoints carry zones", async () => {
            const device = sensor({
                1: async (cluster, attributes) => {
                    if (attributes.includes("childEndpointList")) throw new Error("Timeout");
                    return await Promise.resolve({});
                },
            });
            device.meta.fp400ReportedEndpoints = [2, 3];
            await configure(device);
            for (const id of [3, 4, 5, 6, 7, 8, 9, 10]) expect(occupancyReporting(device, id), `endpoint ${id}`).toStrictEqual([]);
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([3, 2]);
            expect(device.meta.fp400ReportingZones).toBeUndefined();
        });
    });

    describe("zones", () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        /** Starts the definition's polls for `device` and returns a function that stops them. */
        async function start(device: Zh.Device) {
            const definition = await findByDevice(device);
            await definition.onEvent({type: "start", data: {device, state: {}, options: {}, deviceExposesChanged: vi.fn()}});
            return async () => await definition.onEvent({type: "stop", data: {ieeeAddr: device.ieeeAddr}});
        }
        const occupancyReads = (device: Zh.Device, id: number) =>
            vi.mocked(device.getEndpoint(id).read).mock.calls.filter(([cluster]) => cluster === "msOccupancySensing").length;

        it("shares the reporting entries out again once zones are created or removed, here or in the Aqara app", async () => {
            vi.useFakeTimers();
            let zones = [3];
            const device = sensor({1: listing(() => zones)});
            const coordinatorEndpoint = bindToCoordinator(device);
            // Configured before zones were reported.
            device.meta.fp400ReportedEndpoints = [2];
            const stop = await start(device);
            await vi.advanceTimersByTimeAsync(60000);
            expect(device.getEndpoint(3).bind).toHaveBeenCalledWith("msOccupancySensing", coordinatorEndpoint);
            expect(occupancyReporting(device, 3)).toStrictEqual([3600]);
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2, 3]);
            await vi.advanceTimersByTimeAsync(60000);
            expect(occupancyReporting(device, 3)).toStrictEqual([3600]);
            zones = [4];
            await vi.advanceTimersByTimeAsync(60000);
            expect(occupancyReporting(device, 3)).toStrictEqual([3600, 0xffff]);
            expect(occupancyReporting(device, 4)).toStrictEqual([3600]);
            expect(device.meta.fp400ReportedEndpoints).toStrictEqual([2, 4]);
            await stop();
        });

        it("polls occupancy only on the zone endpoints that do not report it", async () => {
            vi.useFakeTimers();
            const device = sensor({1: listing(() => [3])});
            bindToCoordinator(device);
            const stop = await start(device);
            await vi.advanceTimersByTimeAsync(60000);
            expect(occupancyReads(device, 3)).toBe(0);
            for (const id of [4, 5, 6, 7, 8, 9, 10]) expect(occupancyReads(device, id), `endpoint ${id}`).toBe(1);
            await stop();
        });

        const CELLS = `ff${"00".repeat(39)}`;
        // A read of the zone list from endpoint 1, made up: zone 1 with one cell, and zone 5 with none and turned off.
        const ZONE_LIST = hex(`1c5f110101 1000 00 48 4c 0200 0400200130004128${CELLS}1001 0400200530004128${"00".repeat(40)}1000`);
        /** The zone list as herdsman decodes it from the read response. */
        const zoneList = () => {
            const frame = Zcl.Frame.fromBuffer(0xfc0a, Zcl.Header.fromBuffer(ZONE_LIST), ZONE_LIST, fp400.clusters);
            const [record] = frame.payload as {attrId: number; attrData: {elmType: number; elmVal: unknown}[][]}[];
            expect(record.attrId).toBe(0x0010);
            return record.attrData;
        };
        const zoneListReads = (device: Zh.Device) =>
            vi
                .mocked(device.getEndpoint(1).read)
                .mock.calls.filter(([cluster, attributes]) => cluster === "aqaraFp400Config" && attributes.includes("zones"));

        it("publishes the zone list from endpoint 1, as native_zone takes zones", async () => {
            expect(await exposedProperties(sensor())).toEqual(expect.arrayContaining(["native_zones", "native_zone", "native_zone_remove"]));
            const zones = zoneList();
            expect((await receive(sensor(), 1, "aqaraFp400Config", "readResponse", {zones})).state.native_zones).toStrictEqual([
                {zone_id: 1, mask_hex: CELLS, enabled: true},
                {zone_id: 5, mask_hex: "00".repeat(40), enabled: false},
            ]);
            expect((await receive(sensor(), 1, "aqaraFp400Config", "readResponse", {zones: []})).state.native_zones).toStrictEqual([]);
            expect((await receive(sensor(), 4, "aqaraFp400Config", "readResponse", {zones})).state).not.toHaveProperty("native_zones");
        });

        it("publishes nothing from a cut or malformed list, which would read as zones gone", async () => {
            const [zone] = zoneList();
            for (const zones of [
                [zone.slice(0, 3)],
                [[zone[0], zone[1], {elmType: Zcl.DataType.OCTET_STR, elmVal: Buffer.alloc(39)}, zone[3]]],
                [[{elmType: Zcl.DataType.ENUM8, elmVal: 1}, ...zone.slice(1)]],
                "zones",
            ]) {
                expect((await receive(sensor(), 1, "aqaraFp400Config", "readResponse", {zones})).state).not.toHaveProperty("native_zones");
            }
        });

        it("reads the zone list on refresh and after each zone change the sensor accepts", async () => {
            const device = sensor();
            const commands = vi.mocked(device.getEndpoint(1).command).mockResolvedValue({status: 0});
            const definition = await findByDevice(device);
            const meta = {device, message: {}, options: {}, state: {}, mapped: definition};
            const converter = (key: string) => definition.toZigbee.find((c) => c.key.includes(key));
            // @ts-expect-error mock meta
            await converter("native_zones").convertGet(device.getEndpoint(1), "native_zones", meta);
            expect(zoneListReads(device)).toStrictEqual([["aqaraFp400Config", ["zones"], {manufacturerCode: 0x115f}]]);
            // @ts-expect-error mock meta
            await converter("native_zone").convertSet(device.getEndpoint(1), "native_zone", {zone_id: 2, mask_hex: CELLS}, meta);
            // @ts-expect-error mock meta
            await converter("native_zone_remove").convertSet(device.getEndpoint(1), "native_zone_remove", 2, meta);
            expect(zoneListReads(device)).toHaveLength(3);
            commands.mockResolvedValue({status: 1});
            // @ts-expect-error mock meta
            await expect(converter("native_zone_remove").convertSet(device.getEndpoint(1), "native_zone_remove", 2, meta)).rejects.toThrow();
            expect(zoneListReads(device)).toHaveLength(3);
        });

        it("still answers a zone change when the zone list cannot be read after it", async () => {
            const device = sensor({
                1: async (cluster, attributes) => {
                    if (attributes.includes("zones")) throw new Error("Timeout");
                    return await Promise.resolve({});
                },
            });
            vi.mocked(device.getEndpoint(1).command).mockResolvedValue({status: 0});
            const definition = await findByDevice(device);
            const converter = definition.toZigbee.find((c) => c.key.includes("native_zone_remove"));
            // @ts-expect-error mock meta
            await expect(
                converter.convertSet(device.getEndpoint(1), "native_zone_remove", 2, {device, message: {}, options: {}, state: {}}),
            ).resolves.toBeUndefined();
        });

        it("reads the zone list on the first poll, and again once zones were created or removed", async () => {
            vi.useFakeTimers();
            let zones = [3];
            const device = sensor({1: listing(() => zones)});
            const stop = await start(device);
            await vi.advanceTimersByTimeAsync(60000);
            expect(zoneListReads(device)).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(60000);
            expect(zoneListReads(device)).toHaveLength(1);
            zones = [3, 4];
            await vi.advanceTimersByTimeAsync(60000);
            expect(zoneListReads(device)).toHaveLength(2);
            await stop();
        });

        it("does not read the zone list again every minute when it cannot be read, as on Ember coordinators", async () => {
            vi.useFakeTimers();
            let zones = [3, 4];
            const list = listing(() => zones);
            const device = sensor({
                1: async (cluster, attributes) => {
                    if (attributes.includes("zones")) throw new Error("Timeout");
                    return await list(cluster, attributes);
                },
            });
            const stop = await start(device);
            await vi.advanceTimersByTimeAsync(60000);
            expect(zoneListReads(device)).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(120000);
            expect(zoneListReads(device)).toHaveLength(1);
            // The rest of the poll goes on.
            expect(occupancyReads(device, 3)).toBe(3);
            zones = [3];
            await vi.advanceTimersByTimeAsync(60000);
            expect(zoneListReads(device)).toHaveLength(2);
            await stop();
        });

        it("leaves the zones to the poll when no binding to the coordinator is known", async () => {
            vi.useFakeTimers();
            const device = sensor({1: listing(() => [3])});
            const stop = await start(device);
            await vi.advanceTimersByTimeAsync(60000);
            expect(device.getEndpoint(3).configureReporting).not.toHaveBeenCalled();
            expect(occupancyReads(device, 3)).toBe(1);
            expect(device.meta.fp400ReportingZones).toBeUndefined();
            await stop();
        });
    });
});
