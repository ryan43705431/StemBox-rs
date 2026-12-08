{
  description = "StemBox-rs 开发环境";

  inputs.nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in {
      devShells.${system}.default = pkgs.mkShell {
        packages = with pkgs; [
          # Rust / Node
          pkg-config
          rustc
          cargo
          nodejs
          pnpm

          # Tauri 在 Linux 上的运行时依赖
          webkitgtk_4_1        # Tauri v2 默认；若与系统 GNOME 冲突可换 webkitgtk_6_0
          gtk3
          libsoup_3
          librsvg
          libappindicator-gtk3 # 托盘图标（可选）

          # Rust 依赖用到的构建期库
          openssl              # ureq/native-tls（模型下载）
          xz                   # @tauri-apps/cli 的预编译原生绑定链接了 liblzma
        ];

        # 让预编译的 .node 绑定能找到 liblzma
        LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath [ pkgs.xz ];

        # rfd/GTK 的文件对话框要读 org.gtk.Settings.FileChooser，
        # NixOS 下必须显式指到 gtk3 自带的 schema 目录（否则 GLib 直接 abort）
        GSETTINGS_SCHEMA_DIR =
          "${pkgs.gtk3}/share/gsettings-schemas/gtk+3-${pkgs.gtk3.version}/glib-2.0/schemas";

        shellHook = ''
          echo "StemBox-rs 开发环境：rustc $(rustc -V | cut -d' ' -f2) / node $(node -v)"
        '';
      };
    };
}
