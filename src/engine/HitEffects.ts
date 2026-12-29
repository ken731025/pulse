export const EFFECT_GROUPS = ['光能', '星際', '自然', '像素', '派對', '節奏'] as const;
export type HitIntensity = 'soft' | 'normal' | 'strong';

function effect<Id extends string>(
  id: Id, name: string, group: (typeof EFFECT_GROUPS)[number] | '基本',
  primary: string, secondary: string, duration = 420
) {
  return { id, name, group, primary, secondary, duration } as const;
}

export const HIT_EFFECTS = [
  effect('classic', '街機火花', '基本', '#fef08a', '#22d3ee', 440),
  effect('off', '關閉特效', '基本', '#97a9c2', '#60748d'),
  effect('nova', '霓虹星爆', '光能', '#44f3ff', '#b788ff', 350),
  effect('sonar', '音速波紋', '光能', '#80ffec', '#339dff', 470),
  effect('laser', '三稜光束', '光能', '#ff70d1', '#7acaff', 330),
  effect('arc', '高壓電弧', '光能', '#95edff', '#9374ff', 310),
  effect('aurora', '極光絲帶', '光能', '#63ffcf', '#a884ff', 480),
  effect('vortex', '螺旋渦流', '光能', '#ff88cd', '#ae80ff', 450),

  effect('planet', '土星光環', '星際', '#ffbb76', '#fe65a5', 490),
  effect('meteor', '流星雨', '星際', '#76f7ff', '#7896ff'),
  effect('gravity', '黑洞引力', '星際', '#d9a6ff', '#9163ff', 470),
  effect('stars', '星座連線', '星際', '#9ddfff', '#769cff', 510),
  effect('moon', '新月初升', '星際', '#ffec9c', '#92acff', 490),
  effect('warp', '曲速躍遷', '星際', '#73ffdb', '#5186ff', 360),

  effect('flame', '烈火燃燒', '自然', '#ffec75', '#ff633b', 400),
  effect('splash', '浪花四濺', '自然', '#95f8ff', '#37a8ff', 440),
  effect('snow', '冰晶綻放', '自然', '#dcffff', '#7bccff', 460),
  effect('sakura', '櫻花飛舞', '自然', '#ffd4e6', '#ff77a8', 530),
  effect('leaves', '秋葉旋風', '自然', '#ffd067', '#ff723e', 500),
  effect('butterfly', '幻彩蝶舞', '自然', '#ec9bff', '#78deff', 520),

  effect('heart', '像素愛心', '像素', '#ff6594', '#ffb5dc', 450),
  effect('coin', '金幣連擊', '像素', '#fff78c', '#ff9838', 460),
  effect('ghost', '小小幽靈', '像素', '#85fff2', '#ff9df4', 490),
  effect('glitch', '訊號錯位', '像素', '#ff5199', '#30eeff', 290),
  effect('blocks', '方塊解體', '像素', '#6df4ff', '#b279ff', 400),
  effect('cross', '十字閃光', '像素', '#dcff79', '#57efbc', 360),

  effect('fireworks', '夜空煙火', '派對', '#ffe16f', '#ff79c3', 490),
  effect('confetti', '彩紙狂歡', '派對', '#ff96cb', '#69eaff', 520),
  effect('balloons', '氣球升空', '派對', '#ff718e', '#6bd7ff', 540),
  effect('bubbles', '汽水泡泡', '派對', '#91f8ff', '#ffacef', 500),
  effect('crown', '金色王冠', '派對', '#ffed89', '#ff9949', 430),
  effect('stardust', '星星糖', '派對', '#ffe57e', '#ff91ef', 480),

  effect('meter', '跳動音量', '節奏', '#75ffba', '#42baff', 340),
  effect('vinyl', '黑膠唱盤', '節奏', '#ff80c2', '#74edff', 480),
  effect('music', '音符飛揚', '節奏', '#f89cff', '#8af5ff', 510),
  effect('wave', '心跳聲波', '節奏', '#71ffc5', '#51d7fc', 370),
  effect('target', '節拍準星', '節奏', '#feda72', '#ff7454', 350),
  effect('arrows', '加速箭頭', '節奏', '#a6fcff', '#637dff', 380),
] as const;

export type HitEffect = (typeof HIT_EFFECTS)[number];
export type HitEffectId = HitEffect['id'];
export const DEFAULT_HIT_EFFECT = HIT_EFFECTS[0];
const byId = new Map<string, HitEffect>(HIT_EFFECTS.map(item => [item.id, item]));

export function getHitEffect(id: unknown): HitEffect {
  return typeof id === 'string' ? byId.get(id) ?? DEFAULT_HIT_EFFECT : DEFAULT_HIT_EFFECT;
}

export function getHitIntensity(value: unknown): HitIntensity {
  return value === 'soft' || value === 'strong' ? value : 'normal';
}
