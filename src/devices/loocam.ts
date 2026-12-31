import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend, KeyValueAny, ModernExtend} from "../lib/types";

const e = exposes.presets;

const button: ModernExtend = {
    fromZigbee: [
        {
            cluster: "ssIasZone",
            type: ["commandStatusChangeNotification"],

            convert: (model, msg, publish, options, meta) => {
                const data = msg.data;
                const zoneStatus = data.zonestatus;
                const result: KeyValueAny = {};

                const a1 = (zoneStatus & 0x01) !== 0;
                const a2 = (zoneStatus & 0x02) !== 0;
                const battery_low = (zoneStatus & 0x08) !== 0;

                if (a1 && !a2) {
                    result.action = "single";
                } else if (!a1 && a2) {
                    result.action = "double";
                } else if (a1 && a2) {
                    result.action = "long";
                }

                result.battery_low = battery_low;
                return result;
            },
        },
    ],
    exposes: [e.action(["single", "double", "long"]), e.battery_low()],
    isModernExtend: true,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["LNASC1WBS"],
        model: "HW.V1.SBC",
        vendor: "Loocam",
        description: "Smart button",
        extend: [button],
    },
    {
        zigbeeModel: ["LNADSC1WBS"],
        model: "HW.V1.DSC",
        vendor: "Loocam",
        description: "Door and window sensor",
        extend: [m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1", "battery_low"], invertAlarm: true})],
    },
    {
        zigbeeModel: ["LNAWTC2WBS"],
        model: "HW.V1.WTC",
        vendor: "Loocam",
        description: "Water leak detector",
        extend: [m.iasZoneAlarm({zoneType: "water_leak", zoneAttributes: ["alarm_1"], invertAlarm: true})],
    },
    {
        zigbeeModel: ["LNAPRC1WBS"],
        model: "HW.V1.PRC",
        vendor: "Loocam",
        description: "PIR motion sensor",
        extend: [m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1"], invertAlarm: true})],
    },
];
