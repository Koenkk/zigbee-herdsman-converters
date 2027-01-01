import {createTuyaEncryptedLock, type EncryptedLockProfile} from "../lib/tuya/encryptedLock";
import type {DefinitionWithExtend} from "../lib/types";

const ifrProfile: EncryptedLockProfile = {
    stateMode: "motorDp57",
    soundVolume: true,
    credentials: {
        kinds: {pin: 1, fingerprint: 3},
        lockAssignsIds: false,
        credentialLists: false,
    },
};

export const definitions: DefinitionWithExtend[] = [
    createTuyaEncryptedLock(
        {
            fingerprint: [{modelID: "TY0A01", manufacturerName: "_TYST12_snr3p274"}],
            model: "IFR 7001",
            vendor: "Intelbras",
            description: "Smart mortise door lock",
        },
        ifrProfile,
    ),
    createTuyaEncryptedLock(
        {
            // Same board (ZM-300 with a Tuya TYZS5 module) and protocol as the IFR 7001; keypad only, no fingerprint reader.
            fingerprint: [{modelID: "TY0A01", manufacturerName: "_TYST12_xjxt08px"}],
            model: "IFR 3000+",
            vendor: "Intelbras",
            description: "Smart door lock",
        },
        ifrProfile,
    ),
    createTuyaEncryptedLock(
        {
            // Same board and protocol as the IFR 7001, with the differences listed in its lock profile.
            fingerprint: [{modelID: "TY0A01", manufacturerName: "_TYST12_srptwvak"}],
            model: "Stark Zigbee",
            vendor: "NEO by Avant",
            description: "Smart door lock",
        },
        {
            stateMode: "unlockPulseDp8",
            soundVolume: false,
            credentials: {
                kinds: {pin: 1, fingerprint: 3},
                deleteKind: 3,
                replyKind: 3,
                lockAssignsIds: true,
                credentialLists: true,
            },
        },
    ),
];
