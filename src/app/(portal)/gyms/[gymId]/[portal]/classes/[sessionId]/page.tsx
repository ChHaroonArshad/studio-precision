import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { ClassLoading,ClassRosterPage } from "@/components/classes/workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export const metadata:Metadata={title:"Class roster",robots:{index:false}};
type Props={params:Promise<{gymId:string;portal:string;sessionId:string}>};

async function Content({params}:Props){
  await connection();
  const {gymId,portal,sessionId}=await params;
  const role=roleForPortal(portal);
  if(!role||role==="member"||!z.uuid().safeParse(sessionId).success) notFound();
  const access=await requireGymRole(gymId,role);
  return access.kind==="authorized"?<ClassRosterPage {...access} sessionId={sessionId} />:
    <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
}

export default function Page(props:Props){
  return <Suspense fallback={<ClassLoading />}><Content {...props} /></Suspense>;
}
