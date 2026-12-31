import { selectedYear } from "@/lib/workspace";
import { MoreLink, PageHeading } from "@/components/WorkspaceParts";
import EnterpriseDirectory from "@/components/EnterpriseDirectory";

export const dynamic = "force-dynamic";

export default async function Enterprises({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const year = selectedYear((await searchParams).year);
  return <>
    <PageHeading eyebrow="ENTERPRISE ARCHIVE" title="企业能碳档案管理" description="维护企业基础信息、碳管理信息与能碳数据档案，区分法人企业、品牌基地与建设项目。" ><MoreLink href={`/portal?section=enterprises&tab=profile&year=${year}`}> 企业能碳档案</MoreLink></PageHeading>
    <EnterpriseDirectory year={year} />
  </>;
}
