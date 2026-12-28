import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Euro } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { get } from "@/lib/api";
import { money } from "@/lib/format";

interface Row {
  locationId: string;
  code: string;
  name: string;
  tests: number;
  areas: number;
  bundles: number;
  consults: number;
  totalCents: number;
  paidCents: number;
  dueCents: number;
}

const shift = (m: string, by: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y!, mo! - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Head office: telemedicine totals per shop for a month (tests €20, consultations +€29, test + consultation €49). */
export function TelemedSummaryPage() {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["telemed-summary", month],
    queryFn: () =>
      get<{
        month: string;
        rows: Row[];
        totals: Omit<Row, "locationId" | "code" | "name">;
      }>(`/api/hq/telemed/summary${month ? `?month=${month}` : ""}`),
  });
  const m = data?.month ?? month;
  const label = m
    ? new Intl.DateTimeFormat(i18n.language === "it" ? "it-IT" : "en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${m}-01T00:00:00Z`))
    : "";
  const tot = data?.totals;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        eyebrow={t("nav.financeArea")}
        title={t("telemed.hqTitle")}
        subtitle={t("telemed.hqSubtitle")}
        actions={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => m && setMonth(shift(m, -1))}
              aria-label={t("telemed.prevMonth")}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-36 text-center text-[14px] font-medium capitalize">
              {label}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => m && setMonth(shift(m, 1))}
              aria-label={t("telemed.nextMonth")}
            >
              <ChevronRight />
            </Button>
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [t("telemed.hqTests"), tot ? `${tot.tests + tot.bundles}` : "—"],
          [
            t("telemed.hqConsults"),
            tot ? `${tot.consults + tot.bundles}` : "—",
          ],
          [t("telemed.hqCollected"), tot ? money(tot.paidCents) : "—"],
          [t("telemed.hqDue"), tot ? money(tot.dueCents) : "—"],
        ].map(([l, v]) => (
          <div key={l} className="card grid gap-1 p-4">
            <span className="text-[12px] text-muted">{l}</span>
            <span className="text-[20px] font-semibold tabular-nums">{v}</span>
          </div>
        ))}
      </div>
      {isLoading ? (
        <div className="card h-40 animate-pulse" />
      ) : !data?.rows.length ? (
        <EmptyState icon={<Euro />} title={t("telemed.hqEmpty")} />
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line sm:hidden">
            {data.rows.map((r) => (
              <li key={r.locationId} className="grid gap-2 px-4 py-3">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">
                    {r.name}{" "}
                    <span className="text-[12px] font-normal text-subtle">
                      {r.code}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">
                    {money(r.totalCents)}
                  </span>
                </p>
                <dl className="grid grid-cols-3 gap-2 text-[12.5px]">
                  <div>
                    <dt className="text-muted">{t("telemed.colTests")}</dt>
                    <dd className="tabular-nums">{r.tests}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t("telemed.colAreas")}</dt>
                    <dd className="tabular-nums">{r.areas}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t("telemed.colBundles")}</dt>
                    <dd className="tabular-nums">{r.bundles}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t("telemed.colConsults")}</dt>
                    <dd className="tabular-nums">{r.consults}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t("telemed.colPaid")}</dt>
                    <dd className="tabular-nums">{money(r.paidCents)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t("telemed.colDue")}</dt>
                    <dd className="tabular-nums">{money(r.dueCents)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="max-sm:hidden overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13.5px]">
              <thead className="text-left text-[12px] text-muted">
                <tr className="border-b border-line">
                  <th className="px-4 py-2.5 font-medium">
                    {t("telemed.colShop")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {t("telemed.colTests")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {t("telemed.colAreas")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {t("telemed.colBundles")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {t("telemed.colConsults")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {t("telemed.colTotal")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {t("telemed.colPaid")}
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    {t("telemed.colDue")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr
                    key={r.locationId}
                    className="border-b border-line last:border-0"
                  >
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{r.name}</span>{" "}
                      <span className="text-[12px] text-subtle">{r.code}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {r.tests}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {r.areas}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {r.bundles}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {r.consults}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {money(r.totalCents)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {money(r.paidCents)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {money(r.dueCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
