import { useEffect, useRef, useState } from "react";
import { ConfigWrapper } from "@rin/config";
import type { Profile } from "../state/profile";
import { defaultClientConfig } from "../state/config";
import { applyThemeColor } from "../utils/theme-color";
import { readBootstrappedClientConfig } from "./bootstrap-config";
import { client } from "./runtime";

function applyViewportScaling() {
  const highResolutionThreshold = 2560;
  document.documentElement.style.fontSize = window.screen.width >= highResolutionThreshold ? "125%" : "100%";
}

function readInitialClientConfig(): Record<string, unknown> | null {
  try {
    const bootstrappedConfig = readBootstrappedClientConfig();
    if (bootstrappedConfig) {
      return bootstrappedConfig;
    }
    const cachedConfig = sessionStorage.getItem("config");
    if (cachedConfig) {
      return JSON.parse(cachedConfig) as Record<string, unknown>;
    }
  } catch {}
  return null;
}

export function useAppBootstrap() {
  const initializedRef = useRef(false);
  const [profile, setProfile] = useState<Profile | undefined | null>(undefined);
  const [config, setConfig] = useState<ConfigWrapper>(() => {
    const initial = readInitialClientConfig();
    return initial ? new ConfigWrapper(initial, defaultClientConfig) : new ConfigWrapper({}, defaultClientConfig);
  });

  useEffect(() => {
    applyViewportScaling();

    if (initializedRef.current) {
      return;
    }

    const initialConfig = readInitialClientConfig();
    if (initialConfig) {
      try {
        sessionStorage.setItem("config", JSON.stringify(initialConfig));
      } catch {}
      setConfig(new ConfigWrapper(initialConfig, defaultClientConfig));
      applyThemeColor(typeof initialConfig["theme.color"] === "string" ? initialConfig["theme.color"] : undefined);
    }

    client.user.profile().then(({ data, error }) => {
      if (data) {
        setProfile({
          id: data.id,
          avatar: data.avatar || "",
          permission: data.permission,
          name: data.username,
        });
      } else if (error) {
        setProfile(null);
      }
    });

    initializedRef.current = true;
  }, []);

  return { config, profile };
}
