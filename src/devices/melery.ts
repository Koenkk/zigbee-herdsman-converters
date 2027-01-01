import * as m from "../lib/modernExtend";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS011F", ["_TZ3000_bep7ccew"]),
        model: "WWS013-20UT",
        vendor: "MELERY",
        description: "UK double socket with USB-C and power monitoring",
        ota: true,
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({
                endpoints: {left: 1, right: 2},
                multiEndpointSkip: ["power", "current", "voltage", "energy", "power_on_behavior"],
            }),
            tuya.modernExtend.tuyaOnOff({endpoints: ["left", "right"], indicatorMode: true, childLock: true, onOffCountdown: true}),
            {
                configure: [m.setupConfigureForReporting("genOnOff", "onOff", {config: {min: "MIN", max: "MAX", change: 1}})],
                isModernExtend: true,
            },
            m.electricityMeter({
                voltage: {multiplier: 1, divisor: 1},
                current: {multiplier: 1, divisor: 1000},
                power: {multiplier: 1, divisor: 1},
                energy: {multiplier: 1, divisor: 100},
            }),
            m.identify(),
        ],
    },
];
