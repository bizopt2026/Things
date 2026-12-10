import { NavGroups, NewListButtons } from './Sidebar';
import { Link } from './Router';
import { GearIcon } from './icons';
import { hasShellUpdate, useShellUpdate } from '../sync/appUpdate';

/** Narrow screens: the list of lists (Things' iPhone home). */
export function HomeList() {
  const update = useShellUpdate();
  return (
    <div className="home">
      <div className="home-actions"><Link to="/settings" aria-label="설정" className="side-item">{hasShellUpdate(update) && <span className="update-dot" role="img" aria-label="새 버전이 있습니다" title="새 버전이 있습니다" />}<GearIcon /></Link></div>
      <NavGroups large />
      <div className="side-footer" style={{ border: 0 }}><NewListButtons /></div>
    </div>
  );
}
