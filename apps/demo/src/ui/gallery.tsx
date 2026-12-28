import { createRoot } from "react-dom/client";
// The catalog is not exported, so the demo imports it from source.
import { DesignSystemCatalog } from "../../../../packages/react/src/ui/catalog";
import "./index.css";

const root = document.getElementById("root");
if (root) createRoot(root).render(<DesignSystemCatalog />);
