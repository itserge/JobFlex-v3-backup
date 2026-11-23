"use client";
import type { RevenueReport } from "@/lib/revenue-contract";
import type { ReportSales } from "@/lib/roofReportShop/shared";
import { RevenueView } from "./revenue-content";
export default function RevenueMobile({ data, roofReports = null }: { data: RevenueReport; roofReports?: ReportSales | null }) { return <RevenueView data={data} roofReports={roofReports} mobile />; }
