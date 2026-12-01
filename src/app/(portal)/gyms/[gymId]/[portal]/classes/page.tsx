import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { ClassLoading,ClassWorkspace,type ClassQuery } from "@/components/classes/workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export const metadata:Metadata={title:"Classes",robots:{index:false}};
type Props={params:Promise<{gymId:string;portal:string}>;searchParams:Promise<ClassQuery>};

async function Content({params,searchParams}:Props){
  await connection();
  const {gymId,portal}=await params;
  const role=roleForPortal(portal);
  if(!role) notFound();
  const access=await requireGymRole(gymId,role);
  return access.kind==="authorized"?<ClassWorkspace {...access} query={await searchParams} />:
    <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
}

export default function Page(props:Props){
  return <Suspense fallback={<ClassLoading />}><Content {...props} /></Suspense>;
}
