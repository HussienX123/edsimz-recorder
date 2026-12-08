#[cfg(all(
    not(test),
    feature = "dynamic-linking",
    any(target_os = "macos", target_os = "linux"),
    not(target_feature = "crt-static"),
))]
use fframes_dylib as _;
use fframes::{AudioMixOptions, EncoderOptions, RenderOptions, StaticMediaProvider, cli};
use fframes::cli::clap;
use showcase::{ShowcaseMedia, ShowcaseVideo};
use std::process::ExitCode;

#[derive(Debug, clap::Args)]
struct VideoArgs {
    #[arg(long, default_value = "EdSimz Recorder", global = true)]
    title: String,
}

fn main() -> ExitCode {
    let args = cli::parse::<VideoArgs>();
    let media = ShowcaseMedia::prepare().expect("media");
    let title = args.app.title.clone();
    let video = ShowcaseVideo::new(&media, &title);

    cli::new(
        &video,
        RenderOptions {
            media: Some(&media),
            default_font: "Inter",
            audio_mix: AudioMixOptions {
                master_gain_db: 7.5,
                ..Default::default()
            },
            video_encoder_options: EncoderOptions {
                preferred_encoder: Some("libx264"),
                codec_params: Some(&[
                    ("crf", "18"),
                    ("preset", "medium"),
                    ("tune", "animation"),
                ]),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .args(args)
    .default_output("../docs/assets/edsimz-recorder-showcase.mp4")
    .run()
}
