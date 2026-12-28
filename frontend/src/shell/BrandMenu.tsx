// "Gajanan Vada Pav ▾": where you are, and one press to any other business.
import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, LayoutGrid, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { listBrands } from "../api/client";
import { useAsync } from "../api/useAsync";
import { useT } from "../i18n";
import { brandPath } from "./paths";

export function BrandMenu({ brandKey, name }: { brandKey: string; name: string }) {
  const t = useT();
  const navigate = useNavigate();
  const brands = useAsync(() => listBrands(), []);
  const list = brands.status === "ready" ? brands.data : [];
  return (
    <Menu.Root>
      <Menu.Trigger className="brand-menu">
        <span className="brand-menu-name">{name}</span>
        <ChevronDown size={15} aria-hidden="true" />
        <span className="sr-only">{t("app.nav.switch")}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={8} align="start" className="menu-positioner">
          <Menu.Popup className="menu">
            {list.map((b) => (
              <Menu.Item key={b.brand_key} className="menu-item" onClick={() => navigate(brandPath(b.brand_key))}>
                <span>{b.brand}</span>
                {b.brand_key === brandKey && <Check size={16} aria-hidden="true" />}
              </Menu.Item>
            ))}
            <Menu.Separator className="menu-sep" />
            <Menu.Item className="menu-item" onClick={() => navigate("/app")}>
              <LayoutGrid size={16} aria-hidden="true" />
              <span>{t("app.nav.allBrands")}</span>
            </Menu.Item>
            <Menu.Item className="menu-item" onClick={() => navigate("/setup")}>
              <Plus size={16} aria-hidden="true" />
              <span>{t("app.nav.addBrand")}</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
