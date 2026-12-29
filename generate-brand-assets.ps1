$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = $PSScriptRoot
$iconDirectory = Join-Path $root 'icons'
$sizes = @{ 'icon-180.png' = 180; 'icon-192.png' = 192; 'icon-512.png' = 512 }
$androidSizes = @{
  'mipmap-mdpi' = 48
  'mipmap-hdpi' = 72
  'mipmap-xhdpi' = 96
  'mipmap-xxhdpi' = 144
  'mipmap-xxxhdpi' = 192
}

foreach ($item in $sizes.GetEnumerator()) {
  $size = $item.Value
  $bitmap = New-Object System.Drawing.Bitmap($size, $size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.Color]::FromArgb(255, 18, 61, 45))

  $forest = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    [System.Drawing.Point]::new(0, 0),
    [System.Drawing.Point]::new($size, $size),
    [System.Drawing.Color]::FromArgb(255, 18, 61, 45),
    [System.Drawing.Color]::FromArgb(255, 7, 24, 47)
  )
  $graphics.FillRectangle($forest, 0, 0, $size, $size)

  $cream = [System.Drawing.Color]::FromArgb(255, 243, 229, 198)
  $gold = [System.Drawing.Color]::FromArgb(255, 217, 156, 52)
  $earth = [System.Drawing.Color]::FromArgb(255, 111, 75, 49)
  $mountainBrush = New-Object System.Drawing.SolidBrush($earth)
  $mountainPoints = @(
    [System.Drawing.Point]::new([int](0.10 * $size), [int](0.68 * $size)),
    [System.Drawing.Point]::new([int](0.32 * $size), [int](0.40 * $size)),
    [System.Drawing.Point]::new([int](0.45 * $size), [int](0.56 * $size)),
    [System.Drawing.Point]::new([int](0.55 * $size), [int](0.43 * $size)),
    [System.Drawing.Point]::new([int](0.90 * $size), [int](0.68 * $size)),
    [System.Drawing.Point]::new([int](0.90 * $size), [int](0.82 * $size)),
    [System.Drawing.Point]::new([int](0.10 * $size), [int](0.82 * $size))
  )
  $graphics.FillPolygon($mountainBrush, $mountainPoints)

  $pen = New-Object System.Drawing.Pen($cream, [Math]::Max(2, $size * 0.022))
  $graphics.DrawLines($pen, @(
    [System.Drawing.Point]::new([int](0.10 * $size), [int](0.68 * $size)),
    [System.Drawing.Point]::new([int](0.32 * $size), [int](0.40 * $size)),
    [System.Drawing.Point]::new([int](0.45 * $size), [int](0.56 * $size)),
    [System.Drawing.Point]::new([int](0.55 * $size), [int](0.43 * $size)),
    [System.Drawing.Point]::new([int](0.90 * $size), [int](0.68 * $size))
  ))

  $circleSize = [int](0.32 * $size)
  $circleRect = [System.Drawing.Rectangle]::new([int](0.34 * $size), [int](0.16 * $size), $circleSize, $circleSize)
  $circlePen = New-Object System.Drawing.Pen($gold, [Math]::Max(3, $size * 0.026))
  $graphics.DrawEllipse($circlePen, $circleRect)
  $crossPen = New-Object System.Drawing.Pen($gold, [Math]::Max(2, $size * 0.015))
  $graphics.DrawLine($crossPen, [int](0.50 * $size), [int](0.21 * $size), [int](0.50 * $size), [int](0.43 * $size))
  $graphics.DrawLine($crossPen, [int](0.40 * $size), [int](0.32 * $size), [int](0.60 * $size), [int](0.32 * $size))

  $fontFamily = New-Object System.Drawing.FontFamily('Arial')
  $titleFont = New-Object System.Drawing.Font($fontFamily, [int](0.12 * $size), [System.Drawing.FontStyle]::Bold)
  $subtitleFont = New-Object System.Drawing.Font($fontFamily, [int](0.087 * $size), [System.Drawing.FontStyle]::Bold)
  $titleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 248, 232))
  $subtitleBrush = New-Object System.Drawing.SolidBrush($gold)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $graphics.DrawString('SEBEI', $titleFont, $titleBrush, [System.Drawing.RectangleF]::new(0, [int](0.55 * $size), $size, [int](0.11 * $size)), $format)
  $graphics.DrawString('360 MEDIA', $subtitleFont, $subtitleBrush, [System.Drawing.RectangleF]::new(0, [int](0.66 * $size), $size, [int](0.11 * $size)), $format)

  $bitmap.Save((Join-Path $iconDirectory $item.Key), [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()
  $forest.Dispose()
  $mountainBrush.Dispose()
  $pen.Dispose()
  $circlePen.Dispose()
  $crossPen.Dispose()
  $titleFont.Dispose()
  $subtitleFont.Dispose()
  $titleBrush.Dispose()
  $subtitleBrush.Dispose()
  $format.Dispose()
  $fontFamily.Dispose()
}

foreach ($item in $androidSizes.GetEnumerator()) {
  $size = $item.Value
  $bitmap = New-Object System.Drawing.Bitmap($size, $size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.Color]::FromArgb(255, 18, 61, 45))
  $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 217, 156, 52))
  $cream = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 243, 229, 198))
  $fontFamily = New-Object System.Drawing.FontFamily('Arial')
  $font = New-Object System.Drawing.Font($fontFamily, [int](0.16 * $size), [System.Drawing.FontStyle]::Bold)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $graphics.FillPolygon($brush, @(
    [System.Drawing.Point]::new([int](0.10 * $size), [int](0.72 * $size)),
    [System.Drawing.Point]::new([int](0.32 * $size), [int](0.42 * $size)),
    [System.Drawing.Point]::new([int](0.50 * $size), [int](0.64 * $size)),
    [System.Drawing.Point]::new([int](0.64 * $size), [int](0.44 * $size)),
    [System.Drawing.Point]::new([int](0.90 * $size), [int](0.72 * $size))
  ))
  $graphics.DrawString('360', $font, $cream, [System.Drawing.RectangleF]::new(0, [int](0.10 * $size), $size, [int](0.48 * $size)), $format)
  $targetDirectory = Join-Path $root "android\app\src\main\res\$($item.Key)"
  $bitmap.Save((Join-Path $targetDirectory 'ic_launcher.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Save((Join-Path $targetDirectory 'ic_launcher_round.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Save((Join-Path $targetDirectory 'ic_launcher_foreground.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()
  $brush.Dispose()
  $cream.Dispose()
  $font.Dispose()
  $format.Dispose()
  $fontFamily.Dispose()
}

Write-Host "Generated Sebei cultural brand PNG assets."
