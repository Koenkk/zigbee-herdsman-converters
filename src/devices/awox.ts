import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as globalStore from "../lib/store";
import type {DefinitionWithExtend, Fz, KeyValue, KeyValueAny, Tz} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;

export const fzLocal = {
    // TODO: should split?
    awox_color_ctrl: {
        cluster: "lightingColorCtrl",
        type: ["raw", "commandEnhancedMoveHue", "commandStepColorTemp" /* TODO: unused? */], // Limit types to messages we specifically handle
        convert: (model, msg, publish, options, meta) => {
            const payload = msg.data;
            let action = null;

            if (msg.type === "raw") {
                const colorByte = payload[4];
                switch (colorByte) {
                    case 0xd6:
                        action = "color_blue";
                        break;
                    case 0xd4:
                        action = "color_green";
                        break;
                    case 0xd2:
                        action = "color_yellow";
                        break;
                    case 0xd0:
                        action = "color_red";
                        break;
                }
            } else if (msg.type === "commandEnhancedMoveHue") {
                action = "light_movement";
            }

            if (action) {
                return {action: action};
            }
        },
    } satisfies Fz.Converter<"lightingColorCtrl", undefined, ["raw", "commandEnhancedMoveHue", "commandStepColorTemp" /* TODO: unused? */]>,
    awox_level_ctrl: {
        cluster: "genLevelCtrl",
        type: ["raw"], // Limit types to messages we specifically handle
        convert: (model, msg, publish, options, meta) => {
            const payload = msg.data;
            let action = null;

            if (msg.type === "raw" && payload[1] === 0xdf) {
                action = "refresh"; // Unique "Refresh" button
            }
            // DEVELOPER NOTE: Handling for genOnOff, genLevelCtrl (step/move), and genScenes is removed
            // as it's already covered by standard fz converters.

            if (action) {
                return {action: action};
            }
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["raw"]>,
    awox_scenes_raw: {
        cluster: "genScenes",
        type: ["raw"],
        convert: (model, msg, publish, options, meta) => {
            return {action: `recall_${msg.data[msg.data.length - 1]}`};
        },
    } satisfies Fz.Converter<"genScenes", undefined, ["raw"]>,
    awox_colors: {
        cluster: "lightingColorCtrl",
        type: ["raw"],
        convert: (model, msg, publish, options, meta) => {
            const buffer = msg.data;
            const commonForColors = buffer[0] === 17 && buffer[2] === 48 && buffer[3] === 0 && buffer[5] === 8 && buffer[6] === 0;
            let color = null;
            if (commonForColors && [255, 254].includes(buffer[4])) {
                color = "red";
            } else if (commonForColors && [42, 41].includes(buffer[4])) {
                color = "yellow";
            } else if (commonForColors && [85, 84].includes(buffer[4])) {
                color = "green";
            } else if (commonForColors && [170, 169].includes(buffer[4])) {
                color = "blue";
            }

            if (color != null) {
                return {action: color, action_group: msg.groupID};
            }
        },
    } satisfies Fz.Converter<"lightingColorCtrl", undefined, ["raw"]>,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    awox_refreshColored: {
        cluster: "lightingColorCtrl",
        type: ["commandMoveHue"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.movemode === 1 && msg.data.rate === 12) {
                return {action: "refresh_colored", action_group: msg.groupID};
            }
        },
    } satisfies Fz.Converter<"lightingColorCtrl", undefined, ["commandMoveHue"]>,
    awox_refresh: {
        cluster: "genLevelCtrl",
        type: ["raw"],
        convert: (model, msg, publish, options, meta) => {
            const buffer = msg.data;
            const isRefresh = buffer[0] === 17 && buffer[2] === 16 && (buffer[3] === 1 || buffer[3] === 0) && buffer[4] === 1;
            const isRefreshLong = buffer[0] === 17 && buffer[2] === 16 && buffer[3] === 1 && buffer[4] === 2;
            if (isRefresh) {
                return {action: "refresh", action_group: msg.groupID};
            }
            if (isRefreshLong) {
                return {action: "refresh_long", action_group: msg.groupID};
            }
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["raw"]>,
};

const tzLocal = {
    light_onoff_brightness_color: {
        key: [...tz.light_onoff_brightness.key, ...tz.light_color_colortemp.key],
        options: tz.light_color_colortemp.options,
        convertSet: async (entity, key, value, meta) => {
            // The white ring and RGB strip keep their own level, which only changes while lit. A color command lights a part at
            // that level, so it is parked at 1 before the part goes off, otherwise the old color flashes at the next turn on.
            // Remembered per bulb, so turning on does not have to park again. This also holds between a group and its members.
            const bulbs = utils.isGroup(entity) ? entity.members : [entity];
            const setParked = (parked: boolean | "pending") => {
                for (const bulb of bulbs) globalStore.putValue(bulb, "parked", parked);
            };
            const moveToLevel = async (level: number, transtime: number) => {
                const payload = {level, transtime, optionsMask: 1, optionsOverride: 1};
                const start = Date.now();
                await entity.command("genLevelCtrl", "moveToLevel", payload, utils.getOptions(meta.mapped, entity));
                // Commands sent too quickly after each other are dropped. A group command resolves only after the adapter's pause,
                // the transition already runs by then; waiting all of it again leaves the light lingering at level 1.
                const elapsed = transtime > 0 && utils.isGroup(entity) ? Math.min(Date.now() - start, 500) : 0;
                await utils.sleep(Math.max(Math.max(transtime * 100 + 100, 250) - elapsed, 0));
            };

            // Switching takes a while and would overwrite what a later message sets, so that one has to wait for it.
            const switching = globalStore.getValue(entity, "switching");
            if (switching) {
                // Handed over, so the light is not turned on at the old brightness first.
                if (meta.message.brightness !== undefined) globalStore.putValue(entity, "queuedBrightness", meta.message.brightness);
                await switching;
            }

            const state = String(meta.message.state).toLowerCase();
            // Turning off with a transition also needs this, it would end at level 1 with the light still on.
            // https://github.com/Koenkk/zigbee2mqtt/issues/31956
            if ((state === "off" || state === "toggle") && meta.state.state === "ON") {
                const lastOn = globalStore.getValue(entity, "lastOn");
                // The level stays at 1 after OFF, let the next ON restore the previous brightness.
                globalStore.putValue(entity, "brightness", meta.state.brightness);
                globalStore.putValue(entity, "turnedOffWithTransition", true);
                // Cleared by a message turning a bulb on meanwhile, also one sent to its group or to a single member.
                setParked("pending");
                const transtime = utils.getTransition(entity, "brightness", meta).time;
                if (transtime > 0) {
                    await moveToLevel(1, transtime);
                    // The light has been turned on again in the meantime.
                    if (globalStore.getValue(entity, "lastOn") !== lastOn) return;
                }
                const offMessage = {...meta.message, state: "off"};
                const off = (await tz.on_off.convertSet(entity, "state", "off", {...meta, message: offMessage})) as KeyValueAny | undefined;
                // Without a transition park only after the off, so the dimming is not visible.
                if (transtime === 0 && globalStore.getValue(entity, "lastOn") === lastOn) await moveToLevel(1, 0);
                for (const bulb of bulbs) {
                    if (globalStore.getValue(bulb, "parked") === "pending") globalStore.putValue(bulb, "parked", true);
                }
                // The reported level 1 must not replace the brightness to turn on with.
                return {state: {...off?.state, ...(meta.state.brightness !== undefined && {brightness: meta.state.brightness})}};
            }

            const isOn = meta.state.state === "ON";
            const colorKey = tz.light_color_colortemp.key.find((k) => meta.message[k] !== undefined);
            const setsLevel = tz.light_onoff_brightness.key.some((k) => meta.message[k] !== undefined);
            // The white ring and RGB strip share one on/off state, the one that gets its color set while off is the one that turns on.
            const switchesPart = isOn && colorKey !== undefined && (colorKey === "color") === (meta.state.color_mode === "color_temp");
            if (state !== "off" && state !== "toggle" && (setsLevel || switchesPart)) {
                globalStore.putValue(entity, "lastOn", meta.message);
            }
            const parked = bulbs.every((bulb) => globalStore.getValue(bulb, "parked") === true);
            if (state !== "off") setParked(false);

            if (!colorKey || state === "off" || (state === "toggle" && isOn)) {
                return await tz.light_onoff_brightness.convertSet(entity, key, value, meta);
            }

            const setColor = async (message: KeyValue) =>
                (await tz.light_color_colortemp.convertSet(entity, colorKey, message[colorKey], {...meta, message})) as KeyValueAny | undefined;
            const setLevel = async (message: KeyValue) =>
                (await tz.light_onoff_brightness.convertSet(entity, key, value, {...meta, message})) as KeyValueAny | undefined;

            // A color command lights up a light that is off, turn it on properly to keep the state correct.
            if (!switchesPart && isOn) {
                const level = setsLevel ? await setLevel(meta.message) : undefined;
                const color = await setColor(meta.message);
                return {state: {...level?.state, ...color?.state}};
            }

            const switchPart = async () => {
                if (switchesPart) {
                    await tz.on_off.convertSet(entity, "state", "off", {...meta, message: {state: "off"}});
                    await utils.sleep(250);
                }
                // Parks the part that is off now: the one switched away from, or one this converter did not park. A level changed
                // later by e.g. a remote goes unnoticed, the old color can then flash once.
                if (switchesPart || !parked) await moveToLevel(1, 0);
                const color = await setColor({...meta.message, transition: 0});
                // Both parts have their own level, so always set it.
                const brightness = meta.message.brightness_percent === undefined ? (meta.state.brightness ?? 254) : undefined;
                const queued = globalStore.getValue(entity, "queuedBrightness");
                const level = await setLevel({brightness, ...meta.message, state: "on", ...(queued !== undefined && {brightness: queued})});
                return {state: {...color?.state, ...level?.state}};
            };
            globalStore.clearValue(entity, "queuedBrightness");
            const switched = switchPart();
            globalStore.putValue(
                entity,
                "switching",
                switched.catch(() => {}).then(() => globalStore.clearValue(entity, "switching")),
            );
            return await switched;
        },
        convertGet: async (entity, key, meta) => {
            const converter = tz.light_color_colortemp.key.includes(key) ? tz.light_color_colortemp : tz.light_onoff_brightness;
            await converter.convertGet(entity, key, meta);
        },
    } satisfies Tz.Converter,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["ESMLFzm_w6_Dimm"],
        fingerprint: [
            {
                // Factory firmware: identifies as the Telink SDK default model until the AwoX app updates it over BLE
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                hardwareVersion: 0,
                softwareBuildID: "0122052017",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 257, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599, 10], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 257, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                ],
            },
        ],
        model: "12226",
        vendor: "AwoX",
        description: "Dimmable filament lamp",
        extend: [m.light({levelConfig: {features: ["current_level_startup"]}})],
        whiteLabel: [
            {vendor: "EGLO", model: "12226"},
            {vendor: "EGLO", model: "12224", description: "G95 globe dimmable filament bulb, 2200K"},
        ],
    },
    {
        fingerprint: [
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 258},
                    {ID: 3, profileID: 49152, deviceID: 258},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 257},
                    {ID: 3, profileID: 4751, deviceID: 257},
                ],
            },
        ],
        model: "AwoX-light",
        vendor: "AwoX",
        description: "Generic light",
        extend: [m.light()],
        whiteLabel: [
            {vendor: "EGLO", model: "12229"},
            {vendor: "EGLO", model: "12256"},
        ],
    },
    {
        zigbeeModel: ["ERCU_Zm"],
        fingerprint: [
            {
                type: "EndDevice",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                powerSource: "Battery",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 2048, inputClusters: [0, 3, 4, 4096], outputClusters: [0, 3, 4, 5, 6, 8, 768, 4096]},
                    {ID: 3, profileID: 4751, deviceID: 2048, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
        ],
        model: "33952",
        vendor: "AwoX",
        description: "Remote controller",
        fromZigbee: [
            fz.command_on,
            // @deprecated This converter provides generic color actions. Use `awox_remote_actions` for specific color buttons (blue, green, yellow, red).
            fzLocal.awox_colors,
            // @deprecated This converter provides a generic refresh. Use `awox_remote_actions` for the dedicated 'refresh' action.
            fzLocal.awox_refresh,
            // @deprecated This converter provides a generic colored refresh. Use `awox_remote_actions` for specific color buttons.
            fzLocal.awox_refreshColored,
            fz.command_off,
            fz.command_step, // Now handled by fz.command_step
            fz.command_move, // Now handled by fz.command_move
            fz.command_stop,
            fz.command_recall, // Now handled by fz.command_recall
            fz.command_step_color_temperature, // Now handled by fz.command_step_color_temperature
            fzLocal.awox_color_ctrl, // Always at the end to prioritize specific actions.
            fzLocal.awox_level_ctrl,
            fzLocal.awox_scenes_raw,
        ],
        toZigbee: [],
        exposes: [
            e.action([
                "on",
                "off",
                /** @deprecated Use 'color_blue', 'color_green', 'color_yellow', 'color_red' from 'awox_remote_actions' instead. */
                "red", // Deprecated if awox_colors is less precise than the new specific actions.
                /** @deprecated Use 'refresh' from 'awox_remote_actions' instead. */
                "refresh", // Deprecated if fz.awox_refresh is less precise than the new refresh action.
                /** @deprecated Use 'color_blue', 'color_green', 'color_yellow', 'color_red' from 'awox_remote_actions' instead. */
                "refresh_colored", // Deprecated if fz.awox_refreshColored is less precise.
                /** @deprecated Use 'color_blue' from 'awox_remote_actions' instead. */
                "blue",
                /** @deprecated Use 'color_yellow' from 'awox_remote_actions' instead. */
                "yellow",
                /** @deprecated Use 'color_green' from 'awox_remote_actions' instead. */
                "green",
                // The actions below are no longer deprecated by awox_remote_actions as it no longer directly handles them.
                "brightness_step_up",
                "brightness_step_down",
                "brightness_move_up",
                "brightness_move_down",
                "brightness_stop",
                "recall_1",
                "color_temperature_step_up",
                "color_temperature_step_down",

                // New, more precise actions exposed by awox_remote_actions
                "color_blue",
                "color_green",
                "color_yellow",
                "color_red",
                // The actions below are no longer in awox_remote_actions; they are handled by standard converters.
                // "color_temp_warm",
                // "color_temp_cold",
                "light_movement", // This specific action is kept as it's handled by awox_remote_actions
                "refresh", // This specific action is kept as it's handled by awox_remote_actions
                "recall_1", // These actions are handled by fz.command_recall, not awox_remote_actions
                "recall_2", // Same
            ]),
        ],
    },
    {
        zigbeeModel: ["ESMLzm_c5_GU10"],
        fingerprint: [
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 269, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599, 10], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 269, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 269, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599, 10], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 269, inputClusters: [65360, 65361, 4], outputClusters: [65360, 65361]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 258, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096], outputClusters: [6, 25]},
                    {ID: 3, profileID: 49152, deviceID: 258, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 269, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 269, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 269, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 269, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
        ],
        model: "33943/33944/33946",
        vendor: "AwoX",
        description: "LED RGB & brightness",
        extend: [m.light({colorTemp: {range: [153, 370]}, color: {modes: ["xy", "hs"]}})],
    },
    {
        fingerprint: [
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 268, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 268, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 268, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599], outputClusters: [6]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                    {ID: 3, profileID: 4751, deviceID: 268, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 268, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599, 10], outputClusters: [6]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                    {ID: 3, profileID: 4751, deviceID: 268, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 268, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599, 10], outputClusters: [6]},
                    {ID: 242, profileID: 41440, deviceID: 97, inputClusters: [], outputClusters: [33]},
                    {ID: 3, profileID: 4751, deviceID: 268, inputClusters: [65360, 65361, 4], outputClusters: [65360, 65361]},
                ],
            },
        ],
        model: "33957",
        vendor: "AwoX",
        description: "LED light with color temperature",
        extend: [m.light({colorTemp: {range: [153, 454]}})],
        whiteLabel: [{vendor: "EGLO", model: "12239"}],
    },
    {
        zigbeeModel: ["EBF_RGB_Zm"],
        model: "EBF_RGB_Zm",
        vendor: "AwoX",
        description: "LED with adjustable color temp on main ring; extra RGB strip for full colors.",
        version: "0.0.2",
        // The firmware turns an off light on when it gets an off with a transition (moveToLevelWithOnOff).
        meta: {noOffTransitionWhenOff: true},
        toZigbee: [tzLocal.light_onoff_brightness_color],
        extend: [m.light({colorTemp: {range: [153, 370]}, color: {modes: ["xy", "hs"]}}), m.commandsOnOff()],
        configure: async (device) => {
            const endpoint = device.getEndpoint(1);
            // Enable execute_if_off, the color is set while the light is off.
            await endpoint.write("lightingColorCtrl", {options: 1});
            // Any other value makes the firmware overwrite the color temperature on every level change.
            await endpoint.write("genLevelCtrl", {options: 0});
        },
        whiteLabel: [
            {vendor: "EGLO", model: "900566"},
            {vendor: "EGLO", model: "901463"},
            {vendor: "EGLO", model: "901466"},
        ],
    },
    {
        zigbeeModel: ["EGLO_ZM_TW"],
        fingerprint: [
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 268, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096], outputClusters: [6, 25]},
                    {ID: 3, profileID: 49152, deviceID: 268, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
        ],
        model: "33955",
        vendor: "AwoX",
        description: "LED light with color temperature",
        extend: [m.light({colorTemp: {range: [153, 370]}})],
        whiteLabel: [
            {vendor: "EGLO", model: "900316"},
            {vendor: "EGLO", model: "900317"},
            {vendor: "EGLO", model: "900053"},
        ],
    },
    {
        zigbeeModel: ["EGLO_ZM_RGB_W"],
        model: "EGLO_ZM_RGB_W",
        vendor: "AwoX",
        description: "RGB bulb with dedicated 3000 K white LED",
        extend: [m.light({colorTemp: {range: [333, 333], startup: false}, color: {modes: ["xy", "hs"]}})],
        whiteLabel: [{vendor: "EGLO", model: "113135"}],
    },
    {
        zigbeeModel: ["EPIR_Zm"],
        model: "EPIR_Zm",
        vendor: "AwoX",
        description: "Connect-Z motion (PIR) sensor",
        extend: [m.battery(), m.occupancy(), m.commandsOnOff(), m.commandsLevelCtrl()],
        whiteLabel: [{vendor: "EGLO", model: "99106"}],
    },
    {
        zigbeeModel: ["ERCU_WS_Zm"],
        model: "ERCU_WS_Zm",
        vendor: "AwoX",
        description: "Connect-Z magnetic wall mountable light RCU",
        extend: [m.deviceEndpoints({endpoints: {"1": 1, "3": 3}}), m.commandsOnOff(), m.commandsLevelCtrl(), m.commandsColorCtrl()],
        meta: {multiEndpoint: true},
        whiteLabel: [{vendor: "EGLO", model: "900116"}],
    },
    {
        zigbeeModel: ["ESMLzm_TW_GU10"],
        model: "110308",
        vendor: "AwoX",
        description: "Connect.Z GU10 tunable white",
        extend: [m.light({colorTemp: {range: [153, 370]}})],
    },
    {
        zigbeeModel: ["EZMB-RGB-TW-I2C"],
        model: "EZMB-RGB-TW-I2C",
        vendor: "AwoX",
        description: "EGLO Connect-Z LED G95 13.5W RGB + tunable white",
        extend: [m.light({colorTemp: {range: [153, 370]}, color: {modes: ["xy", "hs"], enhancedHue: true}})],
        whiteLabel: [{vendor: "EGLO", model: "12254"}],
    },
    {
        fingerprint: [
            {
                type: "Router",
                manufacturerName: "AwoX",
                modelID: "TLSR82xx",
                endpoints: [
                    {ID: 1, profileID: 260, deviceID: 257, inputClusters: [0, 3, 4, 5, 6, 8, 768, 4096, 64599, 10], outputClusters: [6]},
                    {ID: 3, profileID: 4751, deviceID: 257, inputClusters: [65360, 65361], outputClusters: [65360, 65361]},
                ],
            },
        ],
        model: "110285",
        vendor: "AwoX",
        description: "Smart Home LED Light Bulb E27, ST64, dimmable",
        extend: [m.deviceEndpoints({endpoints: {"1": 1, "3": 3}}), m.light()],
        whiteLabel: [{vendor: "EGLO", model: "110285"}],
    },
    {
        fingerprint: [{modelID: "EGLO-ZMB-TW", manufacturerName: "AwoX"}],
        model: "110385",
        vendor: "AwoX",
        description: "EGLO Connect.Z E27 tunable white filament bulb, 1055 lm",
        extend: [m.identify(), m.light({colorTemp: {range: [153, 370]}, effect: false})],
        whiteLabel: [{vendor: "EGLO", model: "110385"}],
    },
];
