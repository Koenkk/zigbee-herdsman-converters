import * as legacy from "../lib/legacy";
import * as m from "../lib/modernExtend";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const te = tuya.exposes;

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_yenbr4om", "_TZE204_bdblidq3", "_TZE200_bdblidq3", "_TZE28C1000000_uqfph8ah"]),
        model: "BSEED_TS0601_cover",
        vendor: "BSEED",
        description: "Zigbee curtain switch",
        fromZigbee: [legacy.fz.tuya_cover],
        toZigbee: [legacy.tz.tuya_cover_control],
        exposes: [te.coverPosition()],
    },
    {
        fingerprint: tuya.fingerprint("TS011F", ["_TZ3008_2iwjc1vl"]),
        model: "GDG16-PC146ZUKSKM2PDAC1B",
        vendor: "BSEED",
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
                voltage: {multiplier: 1, divisor: 10},
                current: {multiplier: 1, divisor: 1000},
                power: {multiplier: 1, divisor: 10},
                energy: {multiplier: 1, divisor: 100},
            }),
            m.identify(),
        ],
    },
];
