import * as m from "../lib/modernExtend";
import type {Configure, DefinitionExposesFunction, DefinitionWithExtend, DummyDevice, Expose, ModernExtend, Zh} from "../lib/types";
import * as utils from "../lib/utils";

/**
 * Some SMLIGHT router firmwares (e.g. SLZB-06P10 build 20250325) do not
 * advertise a genOnOff input cluster. m.onOff() configure calls
 * getEndpointsWithCluster(), which throws and aborts the whole configuration.
 * Gate the exposes and the configure on the cluster being present so the
 * SLZB-07 LED still gets its switch while the other routers configure cleanly.
 */
function whenGenOnOffPresent(extend: ModernExtend): ModernExtend {
    const present = (device: Zh.Device | DummyDevice): boolean => {
        if (utils.isDummyDevice(device)) return true; // documentation generation: always show
        return device.endpoints?.some((endpoint: Zh.Endpoint) => endpoint.supportsInputCluster("genOnOff")) ?? false;
    };

    const exposeFn: DefinitionExposesFunction = (device, options) => {
        if (!present(device)) return [];
        const result: Expose[] = [];
        for (const item of extend.exposes ?? []) {
            if (typeof item === "function") result.push(...item(device, options));
            else result.push(item);
        }
        return result;
    };

    return {
        ...extend,
        exposes: [exposeFn],
        configure: (extend.configure ?? []).map((configureFn): Configure => {
            return async (device, coordinatorEndpoint, definition) => {
                if (present(device)) await configureFn(device, coordinatorEndpoint, definition);
            };
        }),
        isModernExtend: true,
    };
}

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: [
            "SLZB-06M",
            "SLZB-06",
            "SLZB-06P7",
            "SLZB-06P10",
            "SLZB-07",
            "SLZB-07P10",
            "SLZB-07P7",
            "SLZB-0xp7",
            "SLZB-07Mg24",
            "SLZB-06Mg24",
            "SLZB-06Mg26",
            "SLZB-06Mg26U",
            "SLZB-MR3 CC2674P10",
        ],
        model: "SLZB-06M",
        vendor: "SMLIGHT",
        description: "Router",
        whiteLabel: [
            {vendor: "SMLIGHT", model: "SLZB-06", description: "Router", fingerprint: [{modelID: "SLZB-06"}]},
            {vendor: "SMLIGHT", model: "SLZB-06P7", description: "Router", fingerprint: [{modelID: "SLZB-06P7"}]},
            {vendor: "SMLIGHT", model: "SLZB-06p10", description: "Router", fingerprint: [{modelID: "SLZB-06P10"}]},
            {vendor: "SMLIGHT", model: "SLZB-07", description: "Router", fingerprint: [{modelID: "SLZB-07"}]},
            {vendor: "SMLIGHT", model: "SLZB-07P10", description: "Router", fingerprint: [{modelID: "SLZB-07P10"}]},
            {vendor: "SMLIGHT", model: "SLZB-07P7", description: "Router", fingerprint: [{modelID: "SLZB-07P7"}]},
            {vendor: "SMLIGHT", model: "SLZB-0xp7", description: "Router", fingerprint: [{modelID: "SLZB-0xp7"}]},
            {vendor: "SMLIGHT", model: "SLZB-07Mg24", description: "Router", fingerprint: [{modelID: "SLZB-07Mg24"}]},
            {vendor: "SMLIGHT", model: "SLZB-06Mg24", description: "Router", fingerprint: [{modelID: "SLZB-06Mg24"}]},
            {vendor: "SMLIGHT", model: "SLZB-06Mg26", description: "Router", fingerprint: [{modelID: "SLZB-06Mg26"}]},
            {vendor: "SMLIGHT", model: "SLZB-06Mg26U", description: "Router", fingerprint: [{modelID: "SLZB-06Mg26U"}]},
            {vendor: "SMLIGHT", model: "SLZB-MR3", description: "Router", fingerprint: [{modelID: "SLZB-MR3 CC2674P10"}]},
        ],
        extend: [
            m.linkQuality({reporting: true}),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            whenGenOnOffPresent(m.onOff({powerOnBehavior: false})),
        ],
    },
    {
        zigbeeModel: ["ZREL"],
        model: "ZREL",
        vendor: "SMLIGHT",
        description: "Zigbee-Ethernet router",
        ota: true,
        extend: [m.identify(), m.linkQuality({reporting: true})],
    },
];
