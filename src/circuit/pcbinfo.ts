// PCB data for every part: physical pin numbers and a footprint name (KiCad standard libraries), used by the
// schematic, the KiCad netlist export and the bill of materials.
import { partDef, partPins } from '../parts/registry.ts';

type Props = Record<string, any>;

/** Physical pin number of a pin: numeric ids are pin numbers, otherwise the position in the pin list. */
export function pinNumber(type: string, pinId: string): string {
  const list = partPins(type).list;
  if (/^\d+$/.test(pinId)) return pinId;
  const lead = list.filter((q) => q.kind !== 'terminal' || !list.some((x) => x.kind === 'lead'));
  const i = (lead.length ? lead : list).findIndex((q) => q.id === pinId);
  return String(i >= 0 ? i + 1 : list.findIndex((q) => q.id === pinId) + 1);
}

const leadCount = (type: string) => partPins(type).list.filter((q) => q.kind === 'lead').length;

/** KiCad footprint for a part (library:footprint). */
export function footprintOf(type: string, props: Props = {}): string {
  const def = partDef(type);
  if (!def) return '';
  if (def.footprint) return typeof def.footprint === 'function' ? def.footprint(props) : def.footprint;
  const n = leadCount(type) || partPins(type).list.length;
  const t = type;
  if (def.mcu) return `Module:${t}`;
  if (/^resistor($|-)/.test(t)) return (props.watts ?? 0.25) >= 1 ? 'Resistor_THT:R_Axial_Power_L20.0mm_W6.4mm_P25.40mm' : 'Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal';
  if (/^cap-electrolytic|^cap-tantalum/.test(t)) return `Capacitor_THT:CP_Radial_D${(props.uf ?? 10) >= 470 ? '10.0mm_P5.00mm' : (props.uf ?? 10) >= 100 ? '6.3mm_P2.50mm' : '5.0mm_P2.00mm'}`;
  if (/^cap-/.test(t)) return 'Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm';
  if (/^led($|-)/.test(t) && n <= 2) return `LED_THT:LED_D${props.size ?? 5}.0mm`;
  if (/^led-rgb|^led-bicolor-3/.test(t)) return `LED_THT:LED_D5.0mm-${n}`;
  if (/^diode|^zener|^tvs|1n4/.test(t)) return 'Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal';
  if (/potentiometer|^pot-|trimpot/.test(t)) return 'Potentiometer_THT:Potentiometer_Bourns_3386P_Vertical';
  if (/^(bjt|npn|pnp|mosfet|jfet|scr|triac)-?.*to92|^npn-|^pnp-/.test(t) || /to92/.test(t)) return 'Package_TO_SOT_THT:TO-92_Inline';
  if (/to220/.test(t)) return 'Package_TO_SOT_THT:TO-220-3_Vertical';
  if (/to247/.test(t)) return 'Package_TO_SOT_THT:TO-247-3_Vertical';
  if (/to126/.test(t)) return 'Package_TO_SOT_THT:TO-126-3_Vertical';
  if (/^reg-78l|^reg-79l/.test(t)) return 'Package_TO_SOT_THT:TO-92_Inline';
  if (/^reg-/.test(t)) return 'Package_TO_SOT_THT:TO-220-3_Vertical';
  if (/^ic-|^mcu-/.test(t) && def.leaded) return `Package_DIP:DIP-${n}_W${n >= 24 && /w$|40|wide/i.test(t) ? '15.24' : '7.62'}mm`;
  if (/^male-header-(\d+)x(\d+)/.test(t)) { const [, r, c] = /(\d+)x(\d+)/.exec(t)!; return `Connector_PinHeader_2.54mm:PinHeader_${r}x${c}_P2.54mm_Vertical`; }
  if (/^male-header-ra/.test(t)) return `Connector_PinHeader_2.54mm:PinHeader_1x${n}_P2.54mm_Horizontal`;
  if (/^male-header/.test(t)) return `Connector_PinHeader_2.54mm:PinHeader_1x${n}_P2.54mm_Vertical`;
  if (/^female-header-(\d+)x(\d+)/.test(t)) { const [, r, c] = /(\d+)x(\d+)/.exec(t)!; return `Connector_PinSocket_2.54mm:PinSocket_${r}x${c}_P2.54mm_Vertical`; }
  if (/^female-header/.test(t)) return `Connector_PinSocket_2.54mm:PinSocket_1x${n}_P2.54mm_Vertical`;
  if (/^screw-terminal/.test(t)) return `TerminalBlock:TerminalBlock_bornier-${n}_P5.08mm`;
  if (/^jst-xh/.test(t)) return `Connector_JST:JST_XH_B${n}B-XH-A_1x${String(n).padStart(2, '0')}_P2.50mm_Vertical`;
  if (/^jst-ph/.test(t)) return `Connector_JST:JST_PH_B${n}B-PH-K_1x${String(n).padStart(2, '0')}_P2.00mm_Vertical`;
  if (/^crystal/.test(t)) return 'Crystal:Crystal_HC49-4H_Vertical';
  if (/^inductor/.test(t)) return 'Inductor_THT:L_Radial_D8.7mm_P5.00mm';
  if (/^(pushbutton|tact-switch)/.test(t)) return 'Button_Switch_THT:SW_PUSH_6mm';
  if (/^dip-switch-(\d+)/.test(t)) return `Button_Switch_THT:SW_DIP_SPSTx${String(n / 2).padStart(2, '0')}_Slide_9.78x${(n / 2) * 2.54 + 2}mm_W7.62mm_P2.54mm`;
  if (/buzzer/.test(t)) return 'Buzzer_Beeper:Buzzer_12x9.5RM7.6';
  if (/relay-srd/.test(t)) return 'Relay_THT:Relay_SPDT_SANYOU_SRD_Series_Form_C';
  if (/^seven-seg/.test(t)) return `Display_7Segment:${n > 10 ? 'CA56-12EWA' : 'SA15-11EWA'}`;
  if (/^fuse/.test(t)) return 'Fuse:Fuseholder_Clip-5x20mm_Littelfuse_111_Inline_P20.00x5.00mm_D1.05mm_Horizontal';
  if (def.category === 'Instruments' || def.category === 'Hardware' || /^breadboard/.test(t)) return '';
  if (n) return `Module:${t} (${n} pins, 2.54 mm header)`;
  return `Module:${t}`;
}

/** KiCad symbol library and name for the netlist (best match). */
export function symbolOf(type: string): [string, string] {
  const t = type;
  if (/^resistor/.test(t)) return ['Device', 'R'];
  if (/^cap-electrolytic|^cap-tantalum|^supercap/.test(t)) return ['Device', 'C_Polarized'];
  if (/^cap-/.test(t)) return ['Device', 'C'];
  if (/^led/.test(t)) return ['Device', 'LED'];
  if (/^diode|^zener|^tvs/.test(t)) return ['Device', /zener/.test(t) ? 'D_Zener' : 'D'];
  if (/^npn|bjt/.test(t)) return ['Device', 'Q_NPN_EBC'];
  if (/^pnp/.test(t)) return ['Device', 'Q_PNP_EBC'];
  if (/mosfet/.test(t)) return ['Device', 'Q_NMOS_GDS'];
  if (/potentiometer|^pot-|trimpot/.test(t)) return ['Device', 'R_Potentiometer'];
  if (/^inductor/.test(t)) return ['Device', 'L'];
  if (/^crystal/.test(t)) return ['Device', 'Crystal'];
  if (/header|terminal|jst|molex|connector/.test(t)) return ['Connector', `Conn_01x${String(leadCount(t) || 2).padStart(2, '0')}`];
  if (/pushbutton|tact|button/.test(t)) return ['Switch', 'SW_Push'];
  if (/^ic-555/.test(t)) return ['Timer', 'NE555P'];
  return ['OpenBench', t];
}
