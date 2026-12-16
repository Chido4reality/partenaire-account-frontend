// VAT PHASE 1: the shop's VAT setting for the till, the bar and the receipts — cached for offline (the till must
// keep showing the same VAT line it will record). GET /settings/tax is readable by every role.
// → { tax_available, tax_enabled, tax_rate_bp, tax_mode, tax_label, tax_number, tax_on_receipt } | null
import { useOfflineCachedQuery } from "./offlineQuery";
import api from "./api";

export const TAX_QUERY_KEY = ["settings-tax"];

export function useTaxSettings(enabled = true) {
  const { data } = useOfflineCachedQuery({
    queryKey: TAX_QUERY_KEY,
    queryFn: () => api.get("/settings/tax").then((r) => r.data?.data || null),
    staleTime: 60000,
    enabled,
  });
  return data || null;
}
