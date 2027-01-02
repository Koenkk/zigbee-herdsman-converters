import {createCipheriv, createDecipheriv, randomBytes, randomInt} from "node:crypto";
import {Zcl} from "zigbee-herdsman";
import * as exposes from "../exposes";
import {logger} from "../logger";
import * as m from "../modernExtend";
import type {DefinitionWithExtend, Expose, Fingerprint, Fz, KeyValue, Tz, Zh} from "../types";

const NS = "zhc:tuya:encryptedlock";
const e = exposes.presets;
const ea = exposes.access;

// Older encrypted Tuya lock protocol (TY0A01): base key -> session key handshake, then AES-128-ECB encrypted datapoints.
// Cluster name is "tuyaEncryptedLock"; device.meta falls back to legacy "intelbrasLock" to preserve existing paired sessions in database.db.
type Payload = {payload: Buffer};
interface TuyaEncryptedLockCluster {
    attributes: never;
    commands: {
        dataRequest: Payload;
        baseKey: Payload;
        sessionKey: Payload;
        logReport: Payload;
        syncTime: Payload;
        gatewayStatus: Payload;
    };
    commandResponses: {
        dataResponse: Payload;
        report: Payload;
        baseKey: Payload;
        sessionKey: Payload;
        logReport: Payload;
    };
}

const commands = Object.fromEntries(
    Object.entries({
        dataRequest: 0x00,
        dataResponse: 0x01,
        report: 0x02,
        baseKey: 0x21,
        sessionKey: 0x22,
        logReport: 0x23,
        syncTime: 0x24,
        gatewayStatus: 0x25,
    }).map(([name, Id]) => [name, {name, ID: Id, parameters: [{name: "payload", type: Zcl.BuffaloZclDataType.BUFFER}]}]),
);

interface LockMeta {
    phase: "base" | "session" | "ready";
    baseKey: string;
    nonce: string;
    key?: string;
    sequence: number;
    replay: number;
    authKey: string;
}

interface CredentialRequest {
    type: "pin" | "fingerprint";
    // biome-ignore lint/style/useNamingConvention: MQTT property name
    member_id: number;
    administrator: boolean;
    // biome-ignore lint/style/useNamingConvention: MQTT property name
    credential_id?: number;
}
interface CredentialOperation {
    action: "enroll" | "delete";
    request: CredentialRequest;
    sequence: number;
    responseSequence?: number;
    assignedId?: number;
    cancelSequence?: number;
    previousSequences: Set<number>;
    publish: Tz.Meta["publish"];
    timer: ReturnType<typeof setTimeout>;
}

export type EncryptedLockStateMode = "motorDp57" | "unlockPulseDp8" | "enumDp47";

export interface EncryptedLockCredentialsProfile {
    /** Credential type byte in DP54 requests (and DP55/replies unless overridden below). */
    kinds: Record<CredentialRequest["type"], number>;
    /** Type byte for every DP55 delete request. */
    deleteKind?: number;
    /** Type byte carried by every DP54/DP55 reply; the credential type then comes from the request. */
    replyKind?: number;
    /** The lock picks member, role, reply sequence and the final ID itself, so only the open operation is matched. */
    lockAssignsIds: boolean;
    /** DP58/DP59 list the stored fingerprint and PIN IDs. */
    credentialLists: boolean;
}

export interface EncryptedLockAccessDp {
    action: string;
    hasUserId: boolean;
    /** Whether this access DP may also arrive in commandReport in addition to commandLogReport. */
    allowReport?: boolean;
}

export interface EncryptedLockProfile {
    /** How lock state is reported: DP57 motor state, DP8 unlock pulse with auto-relock, or DP47 enum (0=UNLOCK, 1=LOCK). */
    stateMode: EncryptedLockStateMode;
    /** Whether DP19 sound_volume is supported (default: false). */
    soundVolume?: boolean;
    /** Credential enrollment/deletion support via DP54/DP55. Omit when untested on hardware. */
    credentials?: EncryptedLockCredentialsProfile;
    /** Access event log DPs (commandLogReport, type 2). Defaults to fingerprint (1), PIN (2), and remote (41). */
    accessDps?: Record<number, EncryptedLockAccessDp>;
}

const defaultAccessDps: Record<number, EncryptedLockAccessDp> = {
    1: {action: "access_fingerprint", hasUserId: true},
    2: {action: "access_pin", hasUserId: true},
    41: {action: "access_remote", hasUserId: false, allowReport: true},
};

// DP58/DP59: pairs of (byte number from 1, bit mask), e.g. 01 0c 02 04 = IDs 2, 3 and 10.
function credentialIds(value: Buffer) {
    const ids: number[] = [];
    for (let i = 0; i + 1 < value.length; i += 2) {
        for (let bit = 0; bit < 8; bit++) if (value[i + 1] & (1 << bit)) ids.push((value[i] - 1) * 8 + bit);
    }
    return ids;
}

// Only in-flight operations and recent response sequences; the lock owns all users and credential IDs.
const credentials = new Map<string, CredentialOperation>();
const credentialSequences = new Map<string, Set<number>>();
const credentialTypes = ["pin", "fingerprint"];
const relockTimers = new Map<string, ReturnType<typeof setTimeout>>();
const credentialErrors: Record<number, string> = {
    0: "timeout",
    1: "rejected",
    2: "duplicate",
    3: "capacity",
    4: "invalid_pin",
    5: "pin_length",
    6: "invalid_type",
    7: "busy",
    8: "busy",
    254: "not_found",
};

function clearCredential(ieeeAddr: string) {
    const op = credentials.get(ieeeAddr);
    if (op) clearTimeout(op.timer);
    credentials.delete(ieeeAddr);
    return op;
}

function interruptCredential(ieeeAddr: string) {
    clearCredential(ieeeAddr)?.publish({credential_status: "interrupted", credential_error: "interrupted"});
}

function credentialRequest(action: "enroll" | "delete", value: unknown): CredentialRequest {
    const input = value as CredentialRequest;
    const allowed = ["type", "member_id", "administrator", ...(action === "delete" ? ["credential_id"] : [])];
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some((k) => !allowed.includes(k)) ||
        !credentialTypes.includes(input.type) ||
        !Number.isInteger(input.member_id) ||
        input.member_id < 1 ||
        input.member_id > 999 ||
        (input.administrator !== undefined && typeof input.administrator !== "boolean") ||
        (action === "delete" && (!Number.isInteger(input.credential_id) || input.credential_id < 1 || input.credential_id > 998))
    ) {
        throw new Error("Invalid credential request; deletion requires exactly one credential ID (1-998)");
    }
    return {...input, administrator: input.administrator ?? false};
}

function credentialReply(device: Zh.Device, profile: EncryptedLockCredentialsProfile, dp: number, sequence: number, value: Buffer): KeyValue {
    const op = credentials.get(device.ieeeAddr);
    const type =
        profile.replyKind === undefined
            ? (Object.keys(profile.kinds) as CredentialRequest["type"][]).find((k) => profile.kinds[k] === value[0])
            : value[0] === profile.replyKind
              ? op?.request.type
              : undefined;
    if (value.length !== 9 || !type || value[2] > 1) return {};
    const stage = value[1];
    const member = value.readUInt16BE(3);
    const id = value.readUInt16BE(5);
    if (
        member < 1 ||
        member > 999 ||
        id < 1 ||
        id > 999 ||
        (dp === 54 && ![0, 0xfc, 0xfd, 0xfe, 0xff].includes(stage)) ||
        (dp === 55 && (stage !== 0 || value[7] !== 1))
    )
        return {};
    const seen = credentialSequences.get(device.ieeeAddr) ?? new Set<number>();
    if (dp === 54) seen.add(sequence);
    while (seen.size > 64) seen.delete(seen.values().next().value);
    credentialSequences.set(device.ieeeAddr, seen);
    if (op) {
        const r = op.request;
        // Locks that assign IDs themselves reply with their own member, role and sequence; only the credential ID is ours.
        const own = profile.lockAssignsIds;
        if ((op.action === "enroll" ? 54 : 55) !== dp || r.type !== type) return {};
        if (!own && (r.member_id !== member || r.administrator !== !!value[2])) return {};
        if (dp === 55) {
            if ((!own && sequence !== op.sequence) || id !== r.credential_id) return {};
        } else {
            // Enrollment uses a lock-assigned sequence, not the request sequence. Bind it on the initial reply.
            if (op.previousSequences.has(sequence)) return {};
            if (own) {
                // The first reply names a temporary slot; progress and success carry the final ID.
                if (stage !== 0xfd && stage !== 0xfe) op.assignedId = id;
            } else if (stage === 0 && op.responseSequence === undefined && id !== 999) {
                op.responseSequence = sequence;
                op.assignedId = id;
            }
            const cancelled =
                stage === 0xfe &&
                op.cancelSequence !== undefined &&
                // Cancellation may use a fresh lock-assigned sequence with the allocation sentinel.
                (own || sequence === op.responseSequence || sequence === op.cancelSequence || id === 999) &&
                (id === 999 || id === op.assignedId);
            const rejected = stage === 0xfd && (own || op.responseSequence === undefined);
            if (!own && !cancelled && !rejected && (sequence !== op.responseSequence || id !== op.assignedId)) return {};
        }
    }
    const status =
        dp === 55
            ? value[8] === 0xff
                ? "success"
                : "failed"
            : ({0: "enrolling", 252: "enrolling", 253: "failed", 254: "cancelled", 255: "success"} as Record<number, string>)[stage];
    const result: KeyValue = {
        credential_operation: dp === 54 ? "enroll" : "delete",
        credential_status: status,
        credential_type: type,
        credential_member: member,
        credential_administrator: !!value[2],
        credential_id: id === 999 ? null : id,
        credential_code: value[8],
        credential_error:
            status !== "failed"
                ? "none"
                : dp === 54
                  ? (credentialErrors[value[8]] ?? "rejected")
                  : (({1: "not_found", 2: "protected"} as Record<number, string>)[value[8]] ?? "rejected"),
    };
    if (dp === 54) {
        if (stage === 0) Object.assign(result, {credential_total: value[7], credential_progress: 0});
        else if (stage === 0xfc || stage === 0xff) result.credential_progress = value[7];
    }
    if (op && ["success", "failed", "cancelled"].includes(status)) clearCredential(device.ieeeAddr);
    return result;
}

const be16 = (value: number) => Buffer.from([value >> 8, value & 0xff]);
const be32 = (value: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(value);
    return b;
};
const point = (dp: number, type: number, value: Buffer) => Buffer.concat([Buffer.from([dp, type]), be16(value.length), value]);
const aes = (decipher: boolean, key: Buffer, data: Buffer) => {
    const c = decipher ? createDecipheriv("aes-128-ecb", key, null) : createCipheriv("aes-128-ecb", key, null);
    return Buffer.concat([c.update(data), c.final()]);
};
const uuidKey = (device: Zh.Device) => Buffer.from(device.ieeeAddr.replace("0x", ""), "ascii");
const state = (device: Zh.Device) => (device.meta.tuyaEncryptedLock ?? device.meta.intelbrasLock) as LockMeta | undefined;
const nextSequence = (s: LockMeta) => {
    s.sequence = s.sequence >= 65000 ? 1 : s.sequence + 1;
    return be16(s.sequence);
};

async function send(device: Zh.Device, command: keyof TuyaEncryptedLockCluster["commands"], plain: Buffer, key?: Buffer) {
    const s = state(device);
    s.replay = s.replay >= 65000 ? 1 : s.replay + 1;
    // Persist counters before transmitting so they are never reused after a restart.
    device.save();
    const tail = Buffer.concat([be32(Math.floor(Date.now() / 1000)), be16(s.replay)]);
    const payload = aes(false, key ?? Buffer.from(s.key, "hex"), Buffer.concat([plain, tail]));
    await device
        .getEndpoint(1)
        .command<"tuyaEncryptedLock", keyof TuyaEncryptedLockCluster["commands"], TuyaEncryptedLockCluster>(
            "tuyaEncryptedLock",
            command,
            {payload},
            {disableDefaultResponse: true, disableResponse: true, sendPolicy: "immediate"},
        );
}

async function startSession(device: Zh.Device) {
    interruptCredential(device.ieeeAddr);
    const previous = state(device);
    const s: LockMeta = {
        phase: "base",
        baseKey: randomBytes(16).toString("hex"),
        nonce: randomBytes(4).toString("hex"),
        sequence: previous?.sequence ?? 1,
        replay: previous?.replay ?? 1,
        authKey: previous?.authKey ?? randomInt(100_000_000).toString().padStart(8, "0"),
    };
    device.meta.tuyaEncryptedLock = s;
    delete device.meta.intelbrasLock;
    await send(device, "baseKey", Buffer.concat([nextSequence(s), point(86, 0, Buffer.from(s.baseKey, "hex"))]), uuidKey(device));
}

// The lock relocks itself silently, so report LOCK once the configured delay has passed.
function scheduleRelock(ieeeAddr: string, publish: (payload: KeyValue) => void, options: KeyValue) {
    clearTimeout(relockTimers.get(ieeeAddr));
    const seconds = Number(options?.auto_relock_time ?? 8);
    if (!(seconds > 0)) return;
    const timer = setTimeout(() => {
        relockTimers.delete(ieeeAddr);
        publish({state: "LOCK"});
    }, seconds * 1000);
    timer.unref?.();
    relockTimers.set(ieeeAddr, timer);
}

function createFzLock(
    profile: EncryptedLockProfile,
): Fz.Converter<
    "tuyaEncryptedLock",
    TuyaEncryptedLockCluster,
    ["commandDataResponse", "commandReport", "commandBaseKey", "commandSessionKey", "commandLogReport"]
> {
    const accessDps = profile.accessDps ?? defaultAccessDps;
    return {
        cluster: "tuyaEncryptedLock",
        type: ["commandDataResponse", "commandReport", "commandBaseKey", "commandSessionKey", "commandLogReport"],
        convert: async (model, msg, publish, options) => {
            const s = state(msg.device);
            if (!s) return;
            const payload = Buffer.from(msg.data.payload);
            if (msg.type === "commandBaseKey" || msg.type === "commandSessionKey") {
                if (msg.type === "commandBaseKey" && s.phase === "base") {
                    if (aes(true, uuidKey(msg.device), payload)[2] !== 86) return;
                    s.phase = "session";
                    await send(
                        msg.device,
                        "sessionKey",
                        Buffer.concat([nextSequence(s), point(85, 0, Buffer.from(s.nonce, "hex"))]),
                        Buffer.from(s.baseKey, "hex"),
                    );
                } else if (msg.type === "commandSessionKey" && s.phase === "session") {
                    const plain = aes(true, Buffer.from(s.baseKey, "hex"), payload);
                    if (plain.length !== 10 || plain[2] !== 85) return;
                    s.key = Buffer.concat([Buffer.from(s.nonce, "hex"), plain.subarray(6, 10), Buffer.from("tuya22ff")]).toString("hex");
                    s.phase = "ready";
                    const utc = Math.floor(Date.now() / 1000);
                    await send(msg.device, "syncTime", Buffer.concat([nextSequence(s), be32(utc), be32(utc - new Date().getTimezoneOffset() * 60)]));
                    await send(msg.device, "gatewayStatus", Buffer.concat([nextSequence(s), Buffer.from([1])]));
                    // Register remote authorization (DP48): flag, key ID 1, validity window, max uses, 8 digit key.
                    const auth = Buffer.alloc(21);
                    auth[0] = 1;
                    auth.writeUInt16BE(1, 1);
                    auth.writeUInt32BE(utc - 300, 3);
                    auth.writeUInt32BE(Math.min(utc + 4 * 365 * 86400, 0x7fffffff), 7);
                    auth.writeUInt16BE(0xffff, 11);
                    Buffer.from(s.authKey, "ascii").copy(auth, 13);
                    await send(msg.device, "dataRequest", Buffer.concat([nextSequence(s), point(48, 0, auth)]));
                    logger.info("Encrypted session established", NS);
                }
                return;
            }
            if (s.phase !== "ready") return;
            let plain: Buffer;
            try {
                plain = aes(true, Buffer.from(s.key, "hex"), payload);
            } catch {
                logger.warning("Failed to decrypt frame, renegotiating session", NS);
                await startSession(msg.device);
                return;
            }
            const log = msg.type === "commandLogReport";
            if (log) await send(msg.device, "logReport", plain.subarray(0, 7));
            const result: KeyValue = {};
            for (let offset = log ? 7 : 2; offset + 4 <= plain.length; ) {
                const [dp, type] = [plain[offset], plain[offset + 1]];
                const length = plain.readUInt16BE(offset + 2);
                if (offset + 4 + length > plain.length) break;
                const value = plain.subarray(offset + 4, offset + 4 + length);
                offset += 4 + value.length;
                let handled = false;
                const accessEvent = type === 2 ? accessDps[dp] : undefined;
                if (accessEvent && (log || accessEvent.allowReport)) {
                    handled = true;
                    result.action = accessEvent.action;
                    // Fingerprint, PIN and card events carry the credential ID the lock assigned at enrollment.
                    if (accessEvent.hasUserId && value.length === 4) result.action_user = value.readUInt32BE();
                } else if (dp === 10 && type === 2 && value.length === 4) {
                    // Some variants send battery (DP10) via commandReport, others via commandLogReport.
                    const battery = value.readUInt32BE();
                    if (battery <= 100) {
                        handled = true;
                        result.battery = battery;
                    }
                } else if (!log && profile.stateMode === "motorDp57" && dp === 57 && value.length >= 1) {
                    handled = true;
                    result.state = value[0] ? "UNLOCK" : "LOCK";
                } else if (!log && profile.stateMode === "unlockPulseDp8" && dp === 8 && value.length >= 1) {
                    handled = true;
                    if (value[0]) {
                        result.state = "UNLOCK";
                        scheduleRelock(msg.device.ieeeAddr, publish, options);
                    }
                } else if (!log && profile.stateMode === "enumDp47" && dp === 47 && type === 4 && value.length === 1) {
                    if (value[0] === 0) {
                        handled = true;
                        result.state = "UNLOCK";
                    } else if (value[0] === 1) {
                        handled = true;
                        result.state = "LOCK";
                    }
                } else if (!log && type === 0 && profile.credentials?.credentialLists && (dp === 58 || dp === 59)) {
                    handled = true;
                    result[dp === 58 ? "fingerprint_ids" : "pin_ids"] = credentialIds(value);
                } else if (!log && profile.soundVolume && dp === 19 && value.length >= 1) {
                    handled = true;
                    result.sound_volume = String(value[0]);
                } else if (!log && type === 0 && profile.credentials && (dp === 54 || dp === 55)) {
                    handled = true;
                    Object.assign(result, credentialReply(msg.device, profile.credentials, dp, plain.readUInt16BE(), value));
                } else if (!log && (dp === 48 || dp === 49)) {
                    handled = true;
                    if (value.length >= 1 && value[0] !== 0) logger.warning(`DP${dp} rejected by lock (status ${value[0]})`, NS);
                }
                if (!handled) {
                    logger.debug(
                        `Unhandled DP on ${model.model} (${msg.type}): dp=${dp}, type=${type}, length=${value.length}, value=${value.toString("hex")}`,
                        NS,
                    );
                }
            }
            return result;
        },
    };
}

function createTzCredentials(profile: EncryptedLockCredentialsProfile): Tz.Converter {
    return {
        key: ["credential_enroll", "credential_delete", "credential_cancel"],
        convertSet: async (_entity, key, value, meta) => {
            if (!meta.device) throw new Error("Credential operations require a device");
            const device = meta.device;
            const s = state(device);
            if (s?.phase !== "ready") throw new Error("No encrypted session, wake up the lock and reconfigure");
            let op = credentials.get(device.ieeeAddr);
            if (key === "credential_cancel") {
                if (value !== "CANCEL" || op?.action !== "enroll" || op.cancelSequence !== undefined) throw new Error("No cancellable enrollment");
                op.cancelSequence = Number(nextSequence(s).readUInt16BE());
            } else {
                if (op) throw new Error("A credential operation is already active");
                const action = key === "credential_enroll" ? "enroll" : "delete";
                const request = credentialRequest(action, value);
                op = {
                    action,
                    request,
                    sequence: nextSequence(s).readUInt16BE(),
                    previousSequences: new Set(credentialSequences.get(device.ieeeAddr)),
                    publish: meta.publish,
                    timer: undefined,
                };
                const pending = op;
                op.timer = setTimeout(
                    () => {
                        if (credentials.get(device.ieeeAddr) !== pending) return;
                        clearCredential(device.ieeeAddr);
                        pending.publish({credential_status: "timeout", credential_error: "timeout"});
                    },
                    action === "enroll" ? 90_000 : 15_000,
                );
                op.timer.unref?.();
                credentials.set(device.ieeeAddr, op);
                meta.publish({
                    credential_operation: action,
                    credential_status: "starting",
                    credential_error: "none",
                    credential_code: null,
                    credential_type: request.type,
                    credential_member: request.member_id,
                    credential_administrator: request.administrator,
                    credential_id: request.credential_id ?? null,
                    credential_progress: 0,
                    credential_total: 0,
                });
            }
            const r = op.request;
            const cancel = key === "credential_cancel";
            const kind = op.action === "delete" ? (profile.deleteKind ?? profile.kinds[r.type]) : profile.kinds[r.type];
            const payload = Buffer.concat([
                Buffer.from([kind, cancel ? 0xfe : 0, Number(r.administrator)]),
                be16(r.member_id),
                be16(op.action === "enroll" ? 999 : r.credential_id),
                ...(op.action === "delete" ? [Buffer.from([1])] : []),
            ]);
            try {
                await send(
                    device,
                    "dataRequest",
                    Buffer.concat([be16(cancel ? op.cancelSequence : op.sequence), point(op.action === "enroll" ? 54 : 55, 0, payload)]),
                );
            } catch {
                // Delivery can be uncertain: keep tracking replies until timeout, never resend automatically.
                if (credentials.get(device.ieeeAddr) === op) op.publish({credential_status: "unknown", credential_error: "delivery"});
                throw new Error("Credential delivery uncertain; wait for a reply or timeout before retrying");
            }
        },
    };
}

function createTzLock(profile: EncryptedLockProfile): Tz.Converter {
    return {
        key: profile.soundVolume ? ["state", "sound_volume"] : ["state"],
        convertSet: async (_entity, key, value, meta) => {
            if (credentials.has(meta.device?.ieeeAddr)) throw new Error("A credential operation is active; wait for its result or cancel enrollment");
            const s = state(meta.device);
            if (s?.phase !== "ready") throw new Error("No encrypted session, wake up the lock and reconfigure");
            if (key === "state") {
                const target = String(value).toUpperCase();
                const control = Buffer.concat([Buffer.from([target === "UNLOCK" ? 1 : 0]), be16(1), Buffer.from(s.authKey, "ascii"), be16(1)]);
                await send(meta.device, "dataRequest", Buffer.concat([nextSequence(s), point(49, 0, control)]));
                // A lock that never reports locking only gets its state from what was commanded.
                if (target === "LOCK" && profile.stateMode === "unlockPulseDp8") {
                    clearTimeout(relockTimers.get(meta.device.ieeeAddr));
                    return {state: {state: "LOCK"}};
                }
            } else {
                await send(meta.device, "dataRequest", Buffer.concat([nextSequence(s), point(19, 4, Buffer.from([Number(value)]))]));
            }
        },
    };
}

function createCredentialExposes(profile: EncryptedLockCredentialsProfile): Expose[] {
    const result: Expose[] = [
        ...(["enroll", "delete"] as const).map((action) => {
            const form = new exposes.Composite(`credential_${action}`, `credential_${action}`, ea.SET)
                .withDescription(
                    action === "enroll"
                        ? "Start enrollment, then enter PIN or present finger on the lock. No PIN is sent via MQTT."
                        : "Delete one credential using the member, role and ID reported by the lock.",
                )
                .withFeature(e.enum("type", ea.SET, ["pin", "fingerprint"]))
                .withFeature(e.numeric("member_id", ea.SET).withValueMin(1).withValueMax(999))
                .withFeature(e.binary("administrator", ea.SET, true, false));
            if (action === "delete") form.withFeature(e.numeric("credential_id", ea.SET).withValueMin(1).withValueMax(998));
            return form;
        }),
        e.enum("credential_cancel", ea.SET, ["CANCEL"]).withDescription("Cancel active enrollment; wait for the lock to confirm."),
        e.enum("credential_operation", ea.STATE, ["enroll", "delete"]),
        e.enum("credential_status", ea.STATE, ["starting", "enrolling", "success", "failed", "cancelled", "timeout", "interrupted", "unknown"]),
        e.enum("credential_error", ea.STATE, [
            "none",
            "timeout",
            "rejected",
            "not_found",
            "protected",
            "duplicate",
            "capacity",
            "invalid_pin",
            "pin_length",
            "invalid_type",
            "busy",
            "interrupted",
            "delivery",
        ]),
        e.enum("credential_type", ea.STATE, ["pin", "fingerprint"]),
        e.numeric("credential_member", ea.STATE).withValueMin(1).withValueMax(999),
        e.numeric("credential_id", ea.STATE).withValueMin(1).withValueMax(998).withDescription("ID reported by the lock; no local user database."),
        e.binary("credential_administrator", ea.STATE, true, false),
        e.numeric("credential_progress", ea.STATE).withValueMin(0).withValueMax(255),
        e.numeric("credential_total", ea.STATE).withValueMin(0).withValueMax(255),
        e.numeric("credential_code", ea.STATE).withValueMin(0).withValueMax(255).withDescription("Last result code reported by the lock."),
    ];
    if (profile.credentialLists) {
        result.push(
            e.list("pin_ids", ea.STATE, e.numeric("id", ea.STATE)).withDescription("IDs of the PINs stored on the lock"),
            e.list("fingerprint_ids", ea.STATE, e.numeric("id", ea.STATE)).withDescription("IDs of the fingerprints stored on the lock"),
        );
    }
    return result;
}

export function createTuyaEncryptedLock(
    definition: Pick<DefinitionWithExtend, "model" | "vendor" | "description" | "whiteLabel"> & {fingerprint: Fingerprint[]},
    profile: EncryptedLockProfile,
): DefinitionWithExtend {
    const accessDps = profile.accessDps ?? defaultAccessDps;
    const accessEntries = Object.values(accessDps);
    const lockExposes: Expose[] = [new exposes.Lock().withState("state", "LOCK", "UNLOCK", "State of the lock", ea.STATE_SET), e.battery()];
    if (profile.soundVolume) {
        lockExposes.push(
            e.enum("sound_volume", ea.STATE_SET, ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]).withDescription("Volume level (0 = mute)"),
        );
    }
    if (accessEntries.length > 0) {
        lockExposes.push(e.action(accessEntries.map((a) => a.action)));
        if (accessEntries.some((a) => a.hasUserId)) lockExposes.push(e.lock_action_user());
    }
    if (profile.credentials) {
        lockExposes.push(...createCredentialExposes(profile.credentials));
    }

    const toZigbee: Tz.Converter[] = [createTzLock(profile)];
    if (profile.credentials) {
        toZigbee.push(createTzCredentials(profile.credentials));
    }

    const options =
        profile.stateMode === "unlockPulseDp8"
            ? [
                  e
                      .numeric("auto_relock_time", ea.SET)
                      .withValueMin(0)
                      .withValueMax(120)
                      .withUnit("s")
                      .withDescription(
                          "The lock relocks itself about 8 s after an unlock without reporting it; LOCK is published after this delay (0 = never).",
                      ),
              ]
            : [];

    return {
        ...definition,
        extend: [
            m.deviceAddCustomCluster("tuyaEncryptedLock", {
                name: "tuyaEncryptedLock",
                ID: 0xef00,
                attributes: {},
                commands,
                commandsResponse: commands,
            }),
            // Must run after the custom cluster has been added.
            {
                configure: [
                    async (device) => {
                        const s = state(device);
                        // Reconfiguring must not discard a working session; decryption failures still renegotiate via startSession.
                        if (s?.phase === "ready" && /^[0-9a-f]{32}$/i.test(s.key ?? "")) return;
                        await startSession(device);
                    },
                ],
                isModernExtend: true,
            },
        ],
        fromZigbee: [createFzLock(profile)],
        toZigbee,
        onEvent: (event) => {
            if (event.type === "stop") {
                interruptCredential(event.data.ieeeAddr);
                credentialSequences.delete(event.data.ieeeAddr);
                clearTimeout(relockTimers.get(event.data.ieeeAddr));
                relockTimers.delete(event.data.ieeeAddr);
            }
        },
        exposes: lockExposes,
        ...(options.length > 0 ? {options} : {}),
    };
}
