"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useActiveProjectSession } from "@/components/ProjectGate";

export interface ProjectAsset {
  id: string;
  kind: "audio" | "image" | "text";
  title: string | null;
  originalText: string | null;
  createdAt: string;
  mimeType: string | null;
  signedUrl: string | null;
  objectKey: string | null;
  signedUrlExpiresAt: number;
}

export function useProjectAssets() {
  const { client, projectId } = useActiveProjectSession();
  const [assets, setAssets] = useState<ProjectAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const assetsRef = useRef<ProjectAsset[]>([]);

  const refresh = useCallback(async () => {
    const { data: rows, error: assetError } = await client
      .from("assets")
      .select("id,kind,title,original_text,created_at")
      .eq("project_id", projectId)
      .eq("state", "ready")
      .is("capture_context->>capture_id", null)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    if (assetError) {
      setError(assetError.message);
      setLoading(false);
      return;
    }

    const ids = (rows || []).map((row) => row.id);
    const filesResult = ids.length
      ? await client.from("asset_files").select("asset_id,object_key,mime_type").eq("project_id", projectId).in("asset_id", ids).eq("state", "verified")
      : { data: [], error: null };
    if (filesResult.error) {
      setError(filesResult.error.message);
      setLoading(false);
      return;
    }
    const files = new Map((filesResult.data || []).map((file) => [file.asset_id, file]));
    const next = await Promise.all((rows || []).map(async (row) => {
      const file = files.get(row.id);
      const cached = assetsRef.current.find((asset) => asset.id === row.id);
      let signedUrl = cached && file && cached.objectKey === file.object_key && cached.signedUrlExpiresAt > Date.now() + 60_000
        ? cached.signedUrl
        : null;
      let signedUrlExpiresAt = signedUrl ? cached?.signedUrlExpiresAt || 0 : 0;
      if (file && !signedUrl) {
        const signedResult = await client.storage.from("fabula-assets").createSignedUrl(file.object_key, 3600);
        if (!signedResult.error) {
          signedUrl = signedResult.data.signedUrl;
          signedUrlExpiresAt = Date.now() + 3_500_000;
        }
      }
      return {
        id: row.id,
        kind: row.kind as ProjectAsset["kind"],
        title: row.title,
        originalText: row.original_text,
        createdAt: row.created_at,
        mimeType: file?.mime_type || null,
        signedUrl,
        objectKey: file?.object_key || null,
        signedUrlExpiresAt,
      };
    }));
    assetsRef.current = next;
    setAssets(next);
    setError(null);
    setLoading(false);
  }, [client, projectId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return { assets, loading, error, refresh };
}
