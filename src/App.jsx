import { useMemo } from "react";
import "./App.css";
import FitCheckWidget from "./sdk/FitCheckWidget";
import { parseInitialWidgetConfig } from "./sdk/widgetContract";

function App() {
  const widgetConfig = useMemo(() => parseInitialWidgetConfig(), []);

  return (
    <FitCheckWidget
      initialProductId={widgetConfig.productId || null}
      initialProductImage={widgetConfig.productImage || null}
      initialProductName={widgetConfig.productName || null}
      initialBrand={widgetConfig.brand || null}
      initialCategory={widgetConfig.category || null}
      backendUrl={widgetConfig.backendUrl || undefined}
    />
  );
}

export default App;
