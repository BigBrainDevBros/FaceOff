// The courtyard map with made-up zones and routes, for tests of rules and team play that must not depend on how the real maps are laid out.
import { MAPS as ALL } from '../src/maps/index.js';
const n = (zh, en) => ({ zh, en }), yard = ALL.yard;
export const ZONED = { ...yard,
  zones: [{ id: 'booth', name: n('岗亭', 'Booth'), min: [-240, -10, -200], max: [200, 200, 200] }, { id: 'store', name: n('仓库', 'Warehouse'), min: [520, 40, -220], max: [980, 220, 220] }, { id: 'rail', name: n('铁路', 'Rail'), min: [-1100, -10, -260], max: [-720, 200, 260] }],
  routes: [{ id: 'court', name: n('中庭', 'Court'), pts: [[-20, 0, 1000], [-20, 0, 780], [-20, 0, 450], [-300, 0, 0], [-20, 0, -450], [-20, 0, -780], [-20, 0, -1000]] },
    { id: 'rail', name: n('铁路', 'Rail'), pts: [[-560, 0, 1150], [-880, 0, 1000], [-880, 0, 500], [-880, 0, 0], [-880, 0, -500], [-880, 0, -1000], [-560, 0, -1150]] },
    { id: 'store', name: n('仓库', 'Warehouse'), pts: [[500, 0, 1000], [780, 50, 690], [750, 50, 400], [750, 50, 0], [750, 50, -400], [780, 50, -690], [500, 0, -1000]] }] };
export const MAPS = { yard: ZONED };
