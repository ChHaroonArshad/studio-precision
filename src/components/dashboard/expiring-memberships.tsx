import { Clock3 } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { expiringMemberships } from "@/lib/mock-data";

export function ExpiringMemberships() {
  return (
    <Card className="h-full overflow-hidden">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <p className="type-label text-sage-deep">Member care</p>
          <h2 className="type-section-title mt-1 text-foreground">
            Expiring soon
          </h2>
        </div>
        <Button size="sm" type="button" variant="ghost">
          View all
        </Button>
      </CardHeader>

      <CardContent className="px-0 pb-0 sm:px-0">
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Memberships expiring within seven days</caption>
            <thead>
              <tr className="border-y border-border bg-background/55 text-xs font-semibold text-muted-foreground">
                <th className="px-6 py-3" scope="col">Member</th>
                <th className="px-4 py-3" scope="col">Plan</th>
                <th className="px-4 py-3" scope="col">Expiry</th>
                <th className="px-6 py-3 text-right" scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {expiringMemberships.map((member) => (
                <tr className="border-b border-border last:border-b-0" key={member.name}>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <Avatar initials={member.initials} label={member.name} />
                      <span className="text-sm font-semibold text-foreground">{member.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-sm text-muted-foreground">{member.plan}</td>
                  <td className="px-4 py-4 text-sm font-medium text-foreground">{member.expires}</td>
                  <td className="px-6 py-4 text-right">
                    <Badge variant={member.days <= 2 ? "danger" : "gold"}>
                      {member.days} {member.days === 1 ? "day" : "days"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="divide-y divide-border sm:hidden">
          {expiringMemberships.map((member) => (
            <li className="flex items-center gap-3 px-5 py-4" key={member.name}>
              <Avatar initials={member.initials} label={member.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-foreground">{member.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{member.plan}</span>
              </span>
              <span className="text-right">
                <span className="block text-xs font-bold text-foreground">{member.expires}</span>
                <span className="mt-1 flex items-center gap-1 text-xs text-danger">
                  <Clock3 aria-hidden="true" className="size-3" />
                  {member.days}d
                </span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
