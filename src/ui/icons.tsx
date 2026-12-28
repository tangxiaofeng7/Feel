import {
  Archive, ArrowLeft, Backpack, BedDouble, Book, Box, CalendarPlus, Camera, Car, Check, ChevronDown, ChevronRight,
  ChevronUp, CircleAlert, CircleCheck, CircleMinus, Coins, Crop, Dumbbell, Ellipsis, Footprints, Gamepad2, Gem, Gift, Glasses,
  Guitar, HandCoins, Headphones, Heart, House, Images, Lamp, Laptop, LayoutGrid, Leaf, List, Monitor, Moon, Motorbike, PawPrint, Pencil, Pin,
  Plane, Plus, Refrigerator, RotateCcw, Scissors, Search, Settings, Shirt, ShoppingBag, Smartphone, Sofa, Sticker,
  Tag, Tent, Trash2, TrendingUp, Tv, Undo2, WashingMachine, Watch, Wrench, X, Fuel, ShieldCheck, Puzzle, Copy,
  type LucideIcon,
} from 'lucide-preact';

/** 分类图标代号 → 图标。代号会写进备份，只增加不改名。 */
const CATEGORY_ICONS = {
  phone: Smartphone, laptop: Laptop, monitor: Monitor, headphones: Headphones, camera: Camera, gamepad: Gamepad2,
  tv: Tv, car: Car, motorbike: Motorbike, plane: Plane, sofa: Sofa, bed: BedDouble, fridge: Refrigerator,
  washer: WashingMachine, lamp: Lamp, shirt: Shirt, shoes: Footprints, bag: ShoppingBag, backpack: Backpack,
  watch: Watch, glasses: Glasses, gem: Gem, book: Book, guitar: Guitar, dumbbell: Dumbbell, tent: Tent,
  pet: PawPrint, plant: Leaf, tools: Wrench, gift: Gift, tag: Tag, box: Box,
} satisfies Record<string, LucideIcon>;

export type CategorySymbol = keyof typeof CATEGORY_ICONS;
export const CATEGORY_SYMBOLS = Object.keys(CATEGORY_ICONS) as CategorySymbol[];

const UI_ICONS = {
  add: Plus, alert: CircleAlert, archive: Archive, back: ArrowLeft, calendarAdd: CalendarPlus, camera: Camera,
  check: Check, chevron: ChevronRight, close: X, coins: Coins, copy: Copy, crop: Crop, cutout: Scissors, delete: Trash2, down: ChevronDown,
  edit: Pencil, fuel: Fuel, grid: LayoutGrid, home: House, idle: Moon, library: Images, list: List, more: Ellipsis,
  pin: Pin, puzzle: Puzzle, reached: CircleCheck, remove: CircleMinus, restore: RotateCcw, search: Search,
  sell: HandCoins, settings: Settings, shield: ShieldCheck, sticker: Sticker, tools: Wrench, trend: TrendingUp, undo: Undo2, up: ChevronUp,
  wish: Heart,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof UI_ICONS;

/** 图标只作装饰，含义由旁边的文字或按钮的 aria-label 表达。 */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const Shape = UI_ICONS[name];
  return <Shape size={size} aria-hidden="true" />;
}

export function CategoryIcon({ symbol, color, size = 20 }: { symbol: string; color?: string; size?: number }) {
  // symbol 可能来自备份文件，不认识的显示为标签。
  const Shape = Object.hasOwn(CATEGORY_ICONS, symbol) ? CATEGORY_ICONS[symbol as CategorySymbol] : Tag;
  return <Shape size={size} color={color ? safeColor(color) : 'currentColor'} aria-hidden="true" />;
}

/** 备份里的颜色只接受 6 位十六进制，其他内容显示为灰色。 */
export function safeColor(hex: string): string {
  return /^[0-9A-Fa-f]{6}$/.test(hex) ? `#${hex}` : '#808080';
}
