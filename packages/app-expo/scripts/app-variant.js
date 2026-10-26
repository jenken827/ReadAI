const APP_VARIANTS = {
  development: {
    key: "development",
    name: "ReadAI Dev",
    bundleIdentifier: "com.shifangyuan.readai.dev",
    androidPackage: "com.shifangyuan.readai.dev",
    scheme: "readai-dev",
  },
  preview: {
    key: "preview",
    name: "ReadAI Preview",
    bundleIdentifier: "com.shifangyuan.readai.preview",
    androidPackage: "com.shifangyuan.readai.preview",
    scheme: "readai-preview",
  },
  production: {
    key: "production",
    name: "ReadAI",
    bundleIdentifier: "com.shifangyuan.readai",
    androidPackage: "com.shifangyuan.readai",
    scheme: "readai",
  },
};

const VARIANT_ALIASES = {
  dev: "development",
  development: "development",
  local: "development",
  debug: "development",
  "development-simulator": "development",
  preview: "preview",
  staging: "preview",
  test: "preview",
  prod: "production",
  production: "production",
  release: "production",
};

function normalizeAppVariant(value) {
  const rawVariant = String(value || "")
    .trim()
    .toLowerCase();

  if (VARIANT_ALIASES[rawVariant]) {
    return VARIANT_ALIASES[rawVariant];
  }

  if (rawVariant.includes("production")) {
    return "production";
  }

  if (rawVariant.includes("preview") || rawVariant.includes("staging")) {
    return "preview";
  }

  return "development";
}

function getAppVariant() {
  return normalizeAppVariant(
    process.env.APP_VARIANT || process.env.EAS_BUILD_PROFILE || "development",
  );
}

function getAppVariantConfig() {
  return APP_VARIANTS[getAppVariant()];
}

module.exports = {
  APP_VARIANTS,
  getAppVariant,
  getAppVariantConfig,
  normalizeAppVariant,
};
