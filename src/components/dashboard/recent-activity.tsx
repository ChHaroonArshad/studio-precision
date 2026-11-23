import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { recentActivity } from "@/lib/mock-data";

export function RecentActivity() {
  return (
    <Card className="h-full">
      <CardHeader>
        <p className="type-label text-sage-deep">Live desk</p>
        <h2 className="type-section-title mt-1 text-foreground">Recent activity</h2>
      </CardHeader>
      <CardContent className="pt-3">
        <ol className="divide-y divide-border">
          {recentActivity.map((item) => (
            <li className="flex gap-3 py-4 first:pt-0 last:pb-0" key={`${item.name}-${item.time}`}>
              <Avatar initials={item.initials} label={item.name} />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-6 text-muted-foreground">
                  <span className="font-semibold text-foreground">{item.name}</span> {item.action}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <Badge variant={item.tone}>{item.tone === "sage" ? "Member" : "Update"}</Badge>
                  <time className="text-xs text-muted-foreground">{item.time}</time>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
