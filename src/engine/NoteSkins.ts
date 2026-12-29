export const SKIN_GROUPS = ['霓虹', '晶石', '像素', '機甲', '糖果', '極簡'] as const;
export type SkinGroup = (typeof SKIN_GROUPS)[number];
export type NoteRole = 'main' | 'accent' | 'scratch' | 'gold';

// Stable IDs are saved in player settings. Chart data and hit windows never depend on skins.
function skin<Id extends string>(
  id: Id, name: string, group: SkinGroup | '經典',
  main: string, accent: string, scratch: string
) {
  return { id, name, group, colors: { main, accent, scratch, gold: '#facc15' } } as const;
}

export const NOTE_SKINS = [
  skin('classic', '原版街機', '經典', '#e2e8f0', '#0ea5e9', '#f43f5e'),

  skin('plasma', '電漿光管', '霓虹', '#46faff', '#c58aff', '#ff5599'),
  skin('orbit', '土星光環', '霓虹', '#9efaff', '#818cff', '#ff9671'),
  skin('volt', '雷霆閃電', '霓虹', '#dfff54', '#4eeaff', '#ff6185'),
  skin('wave', '心跳訊號', '霓虹', '#55ffc6', '#64b5ff', '#ff78dd'),
  skin('laser', '雷射瞄準', '霓虹', '#f5d0fe', '#54f5ff', '#ff557c'),
  skin('rift', '時空裂隙', '霓虹', '#ff88ff', '#84ffed', '#ff963e'),

  skin('prism', '極光稜鏡', '晶石', '#89ffd7', '#868aff', '#ff6ebb'),
  skin('cut', '皇家寶鑽', '晶石', '#c5ecff', '#c683ff', '#ff496d'),
  skin('nova', '流星星芒', '晶石', '#ffe789', '#88d5ff', '#ff77ba'),
  skin('ice', '冰川碎片', '晶石', '#d1ffff', '#4aabff', '#ff82b1'),
  skin('crown', '薔薇王冠', '晶石', '#ffb2cd', '#ab96ff', '#ff874c'),
  skin('moon', '月光石', '晶石', '#ffebc2', '#9fa2ff', '#fd7da5'),

  skin('heart', '像素愛心', '像素', '#ff91bb', '#85faff', '#ff663e'),
  skin('alien', '太空訪客', '像素', '#b4ff67', '#68ceff', '#ff809e'),
  skin('blocks', '方塊拼圖', '像素', '#6cf5ff', '#ff96e0', '#ffa262'),
  skin('power', '滿格電池', '像素', '#79ff9a', '#d8a3ff', '#ff7e5f'),
  skin('meter', '跳動音量', '像素', '#adffb4', '#5bd5ff', '#ff87ca'),
  skin('disk', '復古磁片', '像素', '#f7e5ff', '#7bbaff', '#ff748c'),

  skin('hazard', '警戒斜紋', '機甲', '#ffe180', '#6bdbff', '#ff656c'),
  skin('wings', '銀翼戰機', '機甲', '#d4ebff', '#62a9ff', '#ff566c'),
  skin('armor', '鉚釘裝甲', '機甲', '#c7d8ed', '#7fe5b9', '#ff8950'),
  skin('circuit', '電子迴路', '機甲', '#42ffc1', '#9ba3ff', '#ff748d'),
  skin('turbo', '渦輪加速', '機甲', '#ffb37b', '#50f0ff', '#ff5088'),
  skin('visor', '夜視鏡', '機甲', '#d4ff6b', '#7cc1ff', '#ff6b99'),

  skin('taffy', '水果硬糖', '糖果', '#ffb6de', '#87f4d1', '#ff9252'),
  skin('soda', '汽水泡泡', '糖果', '#89f8ff', '#ff9ad9', '#ff995e'),
  skin('melon', '西瓜冰棒', '糖果', '#ff8b99', '#8afbd5', '#ffb348'),
  skin('macaron', '馬卡龍', '糖果', '#ffd4b5', '#b399ff', '#ff709d'),
  skin('cat', '貓掌棉花糖', '糖果', '#fff3db', '#86dbff', '#ff80a8'),
  skin('bow', '蝴蝶糖結', '糖果', '#ff9ed3', '#94e3ff', '#ff9d62'),

  skin('solid', '高對比', '極簡', '#ffffff', '#27b7ff', '#ff3b60'),
  skin('pill', '圓角膠囊', '極簡', '#a2ffeb', '#b394ff', '#ff8492'),
  skin('frame', '空心線框', '極簡', '#fff4dc', '#72e8ff', '#ff779c'),
  skin('dot', '中心圓點', '極簡', '#ffffff', '#74aaff', '#ff6767'),
  skin('double', '平行雙線', '極簡', '#edfeff', '#96ecad', '#ff9981'),
  skin('down', '下拍箭頭', '極簡', '#fffaf2', '#ad91ff', '#ff6c87'),
] as const;

export type NoteSkin = (typeof NOTE_SKINS)[number];
export type NoteSkinId = NoteSkin['id'];
export const DEFAULT_NOTE_SKIN = NOTE_SKINS[0];
const skinById = new Map<string, NoteSkin>(NOTE_SKINS.map(item => [item.id, item]));

export function getNoteSkin(id: unknown): NoteSkin {
  return typeof id === 'string' ? skinById.get(id) ?? DEFAULT_NOTE_SKIN : DEFAULT_NOTE_SKIN;
}
