import { NavGroups, NewListButtons } from './Sidebar';
import { Link } from './Router';
import { GearIcon } from './icons';

/** Narrow screens: the list of lists (Things' iPhone home). */
export function HomeList() {
  return (
    <div className="home">
      <div className="home-actions"><Link to="/settings" aria-label="설정" className="side-item"><GearIcon /></Link></div>
      <NavGroups large />
      <div className="side-footer" style={{ border: 0 }}><NewListButtons /></div>
    </div>
  );
}
