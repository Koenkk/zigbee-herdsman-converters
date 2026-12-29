import {createCipheriv, createDecipheriv} from "node:crypto";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import type {Fz, KeyValueAny, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

// Encrypted Tuya lock protocol shared by the Intelbras IFR 7001 and the NEO by Avant Stark Zigbee.
// Tests start from an established session and play the lock's side with real AES-128-ECB frames.

const KEY = "00112233445566778899aabbccddeeff";

const point = (dp: number, type: number, value: number[]) => [dp, type, value.length >> 8, value.length & 0xff, ...value];
const encrypt = (plain: number[]) => {
    const c = createCipheriv("aes-128-ecb", Buffer.from(KEY, "hex"), null);
    return Buffer.concat([c.update(Buffer.from(plain)), c.final()]);
};
const decrypt = (payload: Buffer) => {
    const d = createDecipheriv("aes-128-ecb", Buffer.from(KEY, "hex"), null);
    return Buffer.concat([d.update(payload), d.final()]);
};

async function setup(manufacturerName: string) {
    const device = mockDevice({modelID: "TY0A01", manufacturerName, endpoints: [{ID: 1, inputClusters: ["genBasic"]}]}, "EndDevice");
    vi.spyOn(device, "save").mockImplementation(() => {});
    device.meta.intelbrasLock = {phase: "ready", key: KEY, baseKey: "", nonce: "", sequence: 1, replay: 1, authKey: "12345678"};
    const definition = await findByDevice(device);
    const endpoint = device.getEndpoint(1);
    const published: KeyValueAny[] = [];
    const publish = (payload: KeyValueAny) => published.push(payload);
    const options: KeyValueAny = {};

    // Lock -> coordinator: one encrypted report with a sequence and datapoints.
    const report = async (sequence: number, ...points: number[][]) => {
        const fz = definition.fromZigbee.find((c) => c.cluster === "intelbrasLock") as Fz.Converter;
        const msg = {type: "commandReport", data: {payload: encrypt([sequence >> 8, sequence & 0xff, ...points.flat()])}, device, endpoint, meta: {}};
        const result = await fz.convert(definition, msg as unknown as Fz.Message, publish, options, {device} as unknown as Fz.Meta);
        if (result) published.push(result);
        return result;
    };
    // Coordinator -> lock: the first converter handling the key, like Zigbee2MQTT.
    const set = async (message: KeyValueAny) => {
        const [key, value] = Object.entries(message)[0];
        const tz = definition.toZigbee.find((c) => c.key.includes(key));
        const meta = {device, message, mapped: definition, publish, state: {}, options} as unknown as Tz.Meta;
        return await tz.convertSet(endpoint, key, value, meta);
    };
    // Plain bytes of the last datapoint sent, after the 2 byte sequence and DP header.
    const lastSent = () => {
        const calls = vi.mocked(endpoint.command).mock.calls.filter((c) => c[1] === "dataRequest");
        const plain = decrypt((calls.at(-1)[2] as {payload: Buffer}).payload);
        const length = plain.readUInt16BE(4);
        return {dp: plain[2], value: [...plain.subarray(6, 6 + length)]};
    };
    const stop = () => definition.onEvent?.({type: "stop", data: {ieeeAddr: device.ieeeAddr}} as never);
    return {device, definition, published, options, report, set, lastSent, stop};
}

describe("NEO by Avant Stark Zigbee", () => {
    let t: Awaited<ReturnType<typeof setup>>;

    beforeEach(async () => {
        vi.useFakeTimers();
        t = await setup("_TYST12_srptwvak");
    });

    afterEach(() => {
        t.stop();
        vi.useRealTimers();
    });

    it("is matched and has no volume control", () => {
        expect(t.definition.model).toBe("Stark Zigbee");
        expect(t.definition.vendor).toBe("NEO by Avant");
        const names = (t.definition.exposes as {name: string}[]).map((x) => x.name);
        expect(names).not.toContain("sound_volume");
        expect(names).toContain("credential_enroll");
        expect(t.definition.options.map((o) => o.name)).toContain("auto_relock_time");
    });

    it("reports UNLOCK on the unlock pulse and LOCK after the relock delay", async () => {
        expect(await t.report(14, point(8, 1, [1]))).toStrictEqual({state: "UNLOCK"});
        vi.advanceTimersByTime(7900);
        expect(t.published.at(-1)).toStrictEqual({state: "UNLOCK"});
        vi.advanceTimersByTime(200);
        expect(t.published.at(-1)).toStrictEqual({state: "LOCK"});
    });

    it("uses the configured relock delay, and 0 turns it off", async () => {
        t.options.auto_relock_time = 3;
        await t.report(14, point(8, 1, [1]));
        vi.advanceTimersByTime(3000);
        expect(t.published.at(-1)).toStrictEqual({state: "LOCK"});
        t.options.auto_relock_time = 0;
        await t.report(15, point(8, 1, [1]));
        vi.advanceTimersByTime(60_000);
        expect(t.published.at(-1)).toStrictEqual({state: "UNLOCK"});
    });

    it("decodes access events and battery like the IFR 7001", async () => {
        const log = async (dp: number, id: number) => {
            const fz = t.definition.fromZigbee.find((c) => c.cluster === "intelbrasLock") as Fz.Converter;
            const header = [0, 11, 0, 0x38, 0x6d, 0x70, 0xb6];
            const msg = {type: "commandLogReport", data: {payload: encrypt([...header, ...point(dp, 2, [0, 0, 0, id])])}, device: t.device, meta: {}};
            return await fz.convert(t.definition, msg as unknown as Fz.Message, () => {}, {}, {device: t.device} as unknown as Fz.Meta);
        };
        expect(await log(2, 10)).toStrictEqual({action: "access_pin", action_user: 10});
        expect(await log(1, 2)).toStrictEqual({action: "access_fingerprint", action_user: 2});
        expect(await log(41, 0)).toStrictEqual({action: "access_remote"});
        expect(await t.report(16, point(10, 2, [0, 0, 0, 100]))).toStrictEqual({battery: 100});
    });

    it("records a commanded LOCK, since the lock never reports it", async () => {
        expect(await t.set({state: "LOCK"})).toStrictEqual({state: {state: "LOCK"}});
        expect(t.lastSent()).toStrictEqual({dp: 49, value: [0, 0, 1, ...Buffer.from("12345678"), 0, 1]});
        expect(await t.set({state: "UNLOCK"})).toBeUndefined();
        expect(t.lastSent().value[0]).toBe(1);
    });

    it("enrolls a PIN that the lock files under its own member, role and ID", async () => {
        await t.set({credential_enroll: {type: "pin", member_id: 50, administrator: false}});
        expect(t.lastSent()).toStrictEqual({dp: 54, value: [1, 0, 0, 0, 50, 3, 231]});
        // Replies as captured from the real lock: own sequences, member 1 as administrator, type byte 3, ID 10.
        expect(await t.report(13, point(54, 0, [3, 0x00, 1, 0, 1, 0, 10, 1, 0]))).toMatchObject({credential_status: "enrolling"});
        expect(await t.report(14, point(54, 0, [3, 0xfc, 1, 0, 1, 0, 10, 1, 0]))).toMatchObject({credential_status: "enrolling"});
        expect(await t.report(15, point(54, 0, [3, 0xff, 1, 0, 1, 0, 10, 1, 0]))).toMatchObject({
            credential_status: "success",
            credential_type: "pin",
            credential_member: 1,
            credential_administrator: true,
            credential_id: 10,
        });
    });

    it("enrolls a fingerprint that moves from a temporary slot to its final ID", async () => {
        await t.set({credential_enroll: {type: "fingerprint", member_id: 1, administrator: false}});
        expect(t.lastSent()).toStrictEqual({dp: 54, value: [3, 0, 0, 0, 1, 3, 231]});
        // A stale reply with an out of range ID must not end the new operation.
        expect(await t.report(12, point(54, 0, [3, 0xfd, 1, 0, 1, 0x36, 0x39, 1, 1]))).toStrictEqual({});
        expect(await t.report(13, point(54, 0, [3, 0x00, 0, 0, 1, 0, 1, 1, 0]))).toMatchObject({credential_status: "enrolling", credential_id: 1});
        expect(await t.report(14, point(54, 0, [3, 0xfc, 1, 0, 1, 0, 10, 1, 0]))).toMatchObject({credential_status: "enrolling", credential_id: 10});
        expect(await t.report(15, point(54, 0, [3, 0xff, 1, 0, 1, 0, 10, 1, 0]))).toMatchObject({
            credential_status: "success",
            credential_type: "fingerprint",
            credential_id: 10,
        });
    });

    it("decodes the stored PIN and fingerprint ID lists", async () => {
        expect(await t.report(16, point(58, 0, [1, 0x0c, 2, 0x04]))).toStrictEqual({fingerprint_ids: [2, 3, 10]});
        expect(await t.report(17, point(59, 0, [1, 0x02]))).toStrictEqual({pin_ids: [1]});
        expect(await t.report(18, point(58, 0, [1, 0x0c]))).toStrictEqual({fingerprint_ids: [2, 3]});
    });

    it("deletes a fingerprint with the same type byte as a PIN", async () => {
        await t.set({credential_delete: {type: "fingerprint", member_id: 1, administrator: true, credential_id: 10}});
        expect(t.lastSent()).toStrictEqual({dp: 55, value: [3, 0, 1, 0, 1, 0, 10, 1]});
        expect(await t.report(19, point(55, 0, [3, 0, 1, 0, 1, 0, 10, 1, 0xff]))).toMatchObject({
            credential_status: "success",
            credential_type: "fingerprint",
        });
    });

    it("deletes a PIN by the ID the lock reported", async () => {
        await t.set({credential_delete: {type: "pin", member_id: 1, administrator: true, credential_id: 10}});
        expect(t.lastSent()).toStrictEqual({dp: 55, value: [3, 0, 1, 0, 1, 0, 10, 1]});
        expect(await t.report(20, point(55, 0, [3, 0, 1, 0, 1, 0, 10, 1, 0xff]))).toMatchObject({
            credential_operation: "delete",
            credential_status: "success",
            credential_id: 10,
        });
    });

    it("ignores a delete reply for another credential", async () => {
        await t.set({credential_delete: {type: "pin", member_id: 1, administrator: true, credential_id: 10}});
        expect(await t.report(21, point(55, 0, [3, 0, 1, 0, 1, 0, 11, 1, 0xff]))).toStrictEqual({});
    });
});

describe("Intelbras IFR 7001", () => {
    let t: Awaited<ReturnType<typeof setup>>;

    beforeEach(async () => {
        vi.useFakeTimers();
        t = await setup("_TYST12_snr3p274");
    });

    afterEach(() => {
        t.stop();
        vi.useRealTimers();
    });

    it("keeps volume control and its own credential type codes", async () => {
        expect((t.definition.exposes as {name: string}[]).map((x) => x.name)).toContain("sound_volume");
        await t.set({credential_enroll: {type: "pin", member_id: 50, administrator: false}});
        expect(t.lastSent().value[0]).toBe(1);
    });

    it("still requires replies for the requested member", async () => {
        await t.set({credential_enroll: {type: "pin", member_id: 50, administrator: false}});
        expect(await t.report(13, point(54, 0, [1, 0x00, 1, 0, 1, 0, 10, 1, 0]))).toStrictEqual({});
    });

    it("does not treat DP8 as an unlock or invent a LOCK state", async () => {
        expect(await t.report(14, point(8, 1, [1]))).toStrictEqual({});
        expect(await t.set({state: "LOCK"})).toBeUndefined();
    });

    it("deletes with its per-type code and ignores the NEO ID lists", async () => {
        await t.set({credential_delete: {type: "pin", member_id: 1, administrator: false, credential_id: 4}});
        expect(t.lastSent().value[0]).toBe(1);
        expect(await t.report(15, point(59, 0, [1, 0x02]))).toStrictEqual({});
    });
});

describe("Intelbras IFR 3000+", () => {
    let t: Awaited<ReturnType<typeof setup>>;

    beforeEach(async () => {
        vi.useFakeTimers();
        t = await setup("_TYST12_xjxt08px");
    });

    afterEach(() => {
        t.stop();
        vi.useRealTimers();
    });

    it("is matched as the IFR 3000+ with the IFR 7001 behaviour", async () => {
        expect(t.definition.model).toBe("IFR 3000+");
        expect((t.definition.exposes as {name: string}[]).map((x) => x.name)).toContain("action_user");
        expect(await t.report(14, point(8, 1, [1]))).toStrictEqual({});
    });

    it("reports which PIN opened the door", async () => {
        // Captured from a real IFR 3000+: administrator PIN (ID 0), then a second PIN (ID 2).
        const log = async (header: number[], id: number) => {
            const fz = t.definition.fromZigbee.find((c) => c.cluster === "intelbrasLock") as Fz.Converter;
            const msg = {type: "commandLogReport", data: {payload: encrypt([...header, ...point(2, 2, [0, 0, 0, id])])}, device: t.device, meta: {}};
            return await fz.convert(t.definition, msg as unknown as Fz.Message, () => {}, {}, {device: t.device} as unknown as Fz.Meta);
        };
        expect(await log([0x00, 0x90, 0x00, 0x6b, 0x17, 0x36, 0x72], 0)).toStrictEqual({action: "access_pin", action_user: 0});
        expect(await log([0x00, 0x99, 0x00, 0x6b, 0x17, 0x36, 0x81], 2)).toStrictEqual({action: "access_pin", action_user: 2});
    });
});
