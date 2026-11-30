import { Badge } from "@/components/ui/badge";
import type { CommunityHostEntry } from "@/lib/supabase/community-host-service";
import { Crown, Mail, MessageCircle } from "lucide-react";

interface CommunityHostListProps {
  hosts: CommunityHostEntry[];
}

/**
 * Daftar host pada satu komunitas. Host utama ditandai khusus karena hanya
 * host utama yang dapat menyetujui pengajuan host baru.
 */
export function CommunityHostList({ hosts }: CommunityHostListProps) {
  if (hosts.length === 0) {
    return <p className="text-xs text-slate-500">Belum ada host terdaftar.</p>;
  }

  return (
    <ul className="space-y-2">
      {hosts.map((host) => (
        <li
          key={host.userId}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5"
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-800">{host.name}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
              {host.email && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3 w-3" />
                  {host.email}
                </span>
              )}
              {host.whatsapp && (
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="h-3 w-3" />
                  {host.whatsapp}
                </span>
              )}
            </div>
          </div>
          {host.isMain ? (
            <Badge variant="tennis" className="shrink-0 gap-1 text-[10px]">
              <Crown className="h-3 w-3" />
              Host Utama
            </Badge>
          ) : (
            <Badge variant="outline" className="shrink-0 text-[10px]">
              Host
            </Badge>
          )}
        </li>
      ))}
    </ul>
  );
}
